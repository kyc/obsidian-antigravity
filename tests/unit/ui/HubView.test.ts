import { App, FileView, Notice, TFile, TFolder, WorkspaceLeaf } from 'obsidian';
import { AgyHubManager } from '../../../src/core/AgyHubManager';
import { ANTIGRAVITY_HUB_VIEW_TYPE, HubView } from '../../../src/ui/HubView';

jest.mock('../../../src/core/AgyHubManager');

describe('HubView', () => {
  let mockHubManager: jest.Mocked<AgyHubManager>;
  let mockLeaf: any;
  let mockApp: App;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    mockHubManager = new AgyHubManager() as jest.Mocked<AgyHubManager>;
    mockHubManager.isRunning = jest.fn().mockReturnValue(false);
    mockHubManager.getHubUrl = jest.fn().mockReturnValue('http://127.0.0.1:4096?section=test');
    mockHubManager.getExecutable = jest.fn().mockReturnValue('/usr/bin/agy');
    mockHubManager.getCurrentProfile = jest.fn().mockReturnValue('antigravity-obsidian');
    mockHubManager.getVaultPath = jest.fn().mockReturnValue('/mock/vault');
    mockHubManager.getDangerouslySkipPermissions = jest.fn().mockReturnValue(false);
    mockHubManager.getProxyUrl = jest.fn().mockReturnValue('');
    mockHubManager.getDefaultAgent = jest.fn().mockReturnValue('');
    mockHubManager.getPreferredPort = jest.fn().mockReturnValue(4096);
    mockHubManager.matchesRunningConfig = jest.fn().mockImplementation((cfg: any) => {
      const safeProfile = String(cfg.profile || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'antigravity-obsidian';
      const safeProxy = (cfg.proxyUrl || '').trim();
      const safeAgent = (cfg.defaultAgent || '').trim();
      const preferredPort = cfg.preferredPort ?? 0;
      const runningExec = mockHubManager.getExecutable();
      return (
        mockHubManager.isRunning() &&
        (cfg.executable === undefined || runningExec === '' || runningExec === cfg.executable) &&
        mockHubManager.getCurrentProfile() === safeProfile &&
        mockHubManager.getVaultPath() === cfg.vaultPath &&
        mockHubManager.getDangerouslySkipPermissions() === cfg.dangerouslySkipPermissions &&
        mockHubManager.getProxyUrl() === safeProxy &&
        mockHubManager.getDefaultAgent() === safeAgent &&
        mockHubManager.getPreferredPort() === preferredPort
      );
    });
    mockHubManager.startHub = jest.fn().mockResolvedValue('http://127.0.0.1:4096?section=test');

    mockApp = new App();
    mockLeaf = {
      app: mockApp,
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (globalThis as { activeDocument?: unknown }).activeDocument;
  });

  it('has the correct view type and display text', () => {
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    expect(view.getViewType()).toBe(ANTIGRAVITY_HUB_VIEW_TYPE);
    expect(view.getIcon()).toBe('sparkles');
    expect(view.getDisplayText()).toBeDefined();
  });

  it('defers hub startup when workspace layout is not ready on boot', async () => {
    mockApp.workspace.layoutReady = false;
    let layoutReadyCallback: (() => void) | null = null;
    mockApp.workspace.onLayoutReady = jest.fn().mockImplementation((cb: () => void) => {
      layoutReadyCallback = cb;
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();

    // Hub start must NOT be called before layoutReady
    expect(mockHubManager.startHub).not.toHaveBeenCalled();
    expect(mockApp.workspace.onLayoutReady).toHaveBeenCalled();

    // Trigger onLayoutReady callback and advance timers for micro-delay
    expect(layoutReadyCallback).not.toBeNull();
    if (layoutReadyCallback) {
      (layoutReadyCallback as () => void)();
    }
    jest.advanceTimersByTime(100);

    // Yield promises
    await Promise.resolve();

    expect(mockHubManager.startHub).toHaveBeenCalledWith(
      '/usr/bin/agy',
      '/mock/vault',
      4096,
      'antigravity-obsidian',
      undefined,
      false,
      '',
    );
  });

  it('starts hub immediately when workspace layout is already ready', async () => {
    mockApp.workspace.layoutReady = true;

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();

    expect(mockHubManager.startHub).toHaveBeenCalledWith(
      '/usr/bin/agy',
      '/mock/vault',
      4096,
      'antigravity-obsidian',
      undefined,
      false,
      '',
    );
  });

  it('does not start hub if closed before layout ready triggers', async () => {
    mockApp.workspace.layoutReady = false;
    let layoutReadyCallback: (() => void) | null = null;
    mockApp.workspace.onLayoutReady = jest.fn().mockImplementation((cb: () => void) => {
      layoutReadyCallback = cb;
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await view.onClose();

    if (layoutReadyCallback) {
      (layoutReadyCallback as () => void)();
    }
    jest.advanceTimersByTime(100);
    await Promise.resolve();

    expect(mockHubManager.startHub).not.toHaveBeenCalled();
  });

  it('cancels startup timer when closed during the deferral delay', async () => {
    mockApp.workspace.layoutReady = false;
    let layoutReadyCallback: (() => void) | null = null;
    mockApp.workspace.onLayoutReady = jest.fn().mockImplementation((cb: () => void) => {
      layoutReadyCallback = cb;
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();

    // Trigger onLayoutReady, which starts the 50ms startup timer
    if (layoutReadyCallback) {
      (layoutReadyCallback as () => void)();
    }

    // Advance 20ms (timer is active), then close the view
    jest.advanceTimersByTime(20);
    await view.onClose();

    // Advance beyond the remaining timer window
    jest.advanceTimersByTime(100);
    await Promise.resolve();

    expect(mockHubManager.startHub).not.toHaveBeenCalled();
  });

  it('can close cleanly without error when onOpen was never called', async () => {
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await expect(view.onClose()).resolves.toBeUndefined();
  });

  it('reuses existing running hub without calling startHub again', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();

    expect(mockHubManager.startHub).not.toHaveBeenCalled();
    expect(mockHubManager.getHubUrl).toHaveBeenCalled();
  });

  it('mounts Electron <webview> with sanitized partition, allowpopups, and bootstrap token URL', async () => {
    (globalThis as { activeDocument?: unknown }).activeDocument = {
      body: { classList: { contains: (cls: string) => cls === 'theme-dark' } },
    };
    mockApp.workspace.layoutReady = true;
    mockHubManager.getHubUrl = jest.fn().mockImplementation((opts?: { hostTheme?: 'dark' | 'light' }) => {
      const theme = opts?.hostTheme ?? 'light';
      return `http://127.0.0.1:4096/?section=test&hostTheme=${theme}&useWebSocket=true#t=boot-tok-123`;
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => '../evil profile!',
    );

    await view.onOpen();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    expect(webview).toBeDefined();
    expect(webview.className).toContain('antigravity-hub-webview');
    expect(webview.getAttribute('allowpopups')).toBe('');
    expect(webview.getAttribute('partition')).toBe('persist:antigravity-evilprofile');
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=boot-tok-123',
    );
  });

  it('reloads <webview> via about:blank and respects isClosed when timer fires', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getHubUrl = jest.fn().mockImplementation((opts?: { hostTheme?: 'dark' | 'light' }) => {
      const theme = opts?.hostTheme ?? 'light';
      return `http://127.0.0.1:4096/?section=test&hostTheme=${theme}&useWebSocket=true#t=tok-xyz`;
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    view.onload();
    await view.onOpen();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    expect(webview).toBeDefined();

    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );
    expect(reloadCall).toBeDefined();

    reloadCall[2]();
    expect(webview.getAttribute('src')).toBe('about:blank');

    jest.advanceTimersByTime(100);
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=tok-xyz',
    );

    // Trigger reload and close before timeout elapses: closed view should not restore src
    reloadCall[2]();
    expect(webview.getAttribute('src')).toBe('about:blank');
    await view.onClose();
    jest.advanceTimersByTime(100);
    expect(webview.getAttribute('src')).toBe('about:blank');
  });

  it('renders an error message with retry button when CLI executable is missing', async () => {
    mockApp.workspace.layoutReady = true;

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => null,
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();

    const loadingBox = view.contentEl.children.find((el: any) =>
      el.className?.includes('antigravity-hub-loading'),
    );
    expect(loadingBox).toBeDefined();
    const errP = loadingBox.children.find((el: any) => el.tagName === 'P');
    expect(errP?.textContent).toContain('CLI');
    const retryBtn = loadingBox.children.find((el: any) => el.tagName === 'BUTTON');
    expect(retryBtn).toBeDefined();
    expect(retryBtn.type).toBe('button');
  });

  it('restarts hub via initHub when reloadWebview is triggered after config drift', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getDangerouslySkipPermissions = jest.fn().mockReturnValue(true);
    mockHubManager.getDefaultAgent = jest.fn().mockReturnValue('');
    mockHubManager.getPreferredPort = jest.fn().mockReturnValue(4096);

    let allowUnrestricted = true;
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
      () => '',
      () => allowUnrestricted,
      () => '',
    );

    view.onload();
    await view.onOpen();
    await Promise.resolve();
    expect(mockHubManager.startHub).not.toHaveBeenCalled();

    // User turns off unrestricted mode; reload action must restart hub instead of reusing unrestricted daemon
    allowUnrestricted = false;
    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );
    expect(reloadCall).toBeDefined();

    reloadCall[2]();
    await Promise.resolve();

    expect(mockHubManager.startHub).toHaveBeenCalledWith(
      '/usr/bin/agy',
      '/mock/vault',
      4096,
      'antigravity-obsidian',
      '',
      false,
      '',
    );
  });

  it('refreshHub re-initializes an open view and does nothing once closed', async () => {
    mockApp.workspace.layoutReady = true;
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();
    expect(mockHubManager.startHub).toHaveBeenCalledTimes(1);

    view.refreshHub();
    await Promise.resolve();
    expect(mockHubManager.startHub).toHaveBeenCalledTimes(2);

    await view.onClose();
    view.refreshHub();
    await Promise.resolve();
    expect(mockHubManager.startHub).toHaveBeenCalledTimes(2);
  });

  it('compares sanitized profile on fast path so unsanitized input does not needlessly restart hub', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getCurrentProfile = jest.fn().mockReturnValue('evilprofile');
    mockHubManager.getDefaultAgent = jest.fn().mockReturnValue('');
    mockHubManager.getPreferredPort = jest.fn().mockReturnValue(4096);

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => '../evil profile!',
    );

    await view.onOpen();
    await Promise.resolve();

    expect(mockHubManager.startHub).not.toHaveBeenCalled();
  });

  it('cancels previous reload timer on repeated reload clicks and on close', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    let urlCallCount = 0;
    mockHubManager.getHubUrl = jest.fn().mockImplementation(() => {
      urlCallCount += 1;
      return `http://127.0.0.1:4096/?call=${urlCallCount}`;
    });

    const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    view.onload();
    await view.onOpen();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );

    // Trigger reload twice within 50ms: first timer must be cancelled
    reloadCall[2]();
    jest.advanceTimersByTime(50);
    reloadCall[2]();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // At 50ms after second click (100ms after first), src must still be about:blank
    jest.advanceTimersByTime(50);
    expect(webview.getAttribute('src')).toBe('about:blank');

    // At 100ms after second click, only the second reload's URL is applied
    jest.advanceTimersByTime(50);
    expect(webview.getAttribute('src')).toBe(`http://127.0.0.1:4096/?call=${urlCallCount}`);

    // Trigger reload and close before timeout: clearTimeout must cancel pending timer
    clearTimeoutSpy.mockClear();
    reloadCall[2]();
    await view.onClose();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    clearTimeoutSpy.mockRestore();
  });

  it('does not accumulate registerDomEvent listeners across repeated error retries', async () => {
    mockApp.workspace.layoutReady = true;
    let shouldFail = true;
    mockHubManager.startHub = jest.fn().mockImplementation(async () => {
      if (shouldFail) {
        throw new Error('temporary failure');
      }
      return 'http://127.0.0.1:4096/?useWebSocket=true';
    });

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();
    await Promise.resolve();

    // Only a single delegated click listener should be registered on contentEl
    expect(view.registerDomEvent).toHaveBeenCalledTimes(1);
    const clickHandler = (view.registerDomEvent as jest.Mock).mock.calls[0][2];

    const getRetryBtn = () => {
      const box = view.contentEl.children.find((el: any) =>
        el.className?.includes('antigravity-hub-loading'),
      );
      return box?.children.find((el: any) => el.tagName === 'BUTTON');
    };

    // Click retry multiple times while failing
    for (let i = 0; i < 3; i += 1) {
      const btn = getRetryBtn();
      expect(btn).toBeDefined();
      clickHandler({ target: btn });
      await Promise.resolve();
      await Promise.resolve();
    }

    // Listener count must remain 1 (no leak across retries)
    expect(view.registerDomEvent).toHaveBeenCalledTimes(1);
    expect(mockHubManager.startHub).toHaveBeenCalledTimes(4);

    // Succeed on next retry
    shouldFail = false;
    clickHandler({ target: getRetryBtn() });
    await Promise.resolve();
    await Promise.resolve();

    expect(mockHubManager.startHub).toHaveBeenCalledTimes(5);
    expect(view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW')).toBeDefined();
  });

  it('re-binds delegated retry click listener when reopened after onunload', async () => {
    mockApp.workspace.layoutReady = true;
    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    expect(view.registerDomEvent).toHaveBeenCalledTimes(1);

    // Re-opening without unload reuses the existing delegated listener
    await view.onOpen();
    expect(view.registerDomEvent).toHaveBeenCalledTimes(1);

    // After onunload (which tears down Component DOM listeners), onOpen must re-bind it
    view.onunload();
    await view.onOpen();
    expect(view.registerDomEvent).toHaveBeenCalledTimes(2);
  });

  it('mints a fresh authenticated URL on Open in browser and notifies when stopped', async () => {
    const openSpy = jest.fn();
    (globalThis as { activeWindow?: unknown }).activeWindow = { open: openSpy };
    (globalThis as { activeDocument?: unknown }).activeDocument = {
      body: { classList: { contains: (cls: string) => cls === 'theme-dark' } },
    };

    try {
      mockHubManager.getAuthenticatedHubUrl = jest
        .fn()
        .mockResolvedValueOnce('http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=fresh-tok')
        .mockResolvedValueOnce('');

      const view = new HubView(
        mockLeaf as WorkspaceLeaf,
        mockHubManager,
        () => '/usr/bin/agy',
        () => '/mock/vault',
        () => 4096,
        () => 'antigravity-obsidian',
      );
      view.onload();

      const externalLinkCall = (view.addAction as jest.Mock).mock.calls.find(
        (call) => call[0] === 'external-link',
      );
      expect(externalLinkCall).toBeDefined();

      externalLinkCall[2]();
      await Promise.resolve();
      expect(mockHubManager.getAuthenticatedHubUrl).toHaveBeenCalledWith({ hostTheme: 'dark' });
      expect(openSpy).toHaveBeenCalledWith(
        'http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=fresh-tok',
        '_blank',
      );

      (Notice as unknown as jest.Mock).mockClear();
      externalLinkCall[2]();
      await Promise.resolve();
      expect(Notice).toHaveBeenCalledTimes(1);
    } finally {
      delete (globalThis as { activeWindow?: unknown }).activeWindow;
      delete (globalThis as { activeDocument?: unknown }).activeDocument;
    }
  });

  it('mints a fresh authenticated URL when attaching to an already-running hub', async () => {
    (globalThis as { activeDocument?: unknown }).activeDocument = {
      body: { classList: { contains: (cls: string) => cls === 'theme-dark' } },
    };
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getHubUrl = jest
      .fn()
      .mockReturnValue('http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=stale-tok');
    mockHubManager.getAuthenticatedHubUrl = jest
      .fn()
      .mockResolvedValue('http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=fresh-tok');

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );

    await view.onOpen();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockHubManager.startHub).not.toHaveBeenCalled();
    expect(mockHubManager.getAuthenticatedHubUrl).toHaveBeenCalledWith({ hostTheme: 'dark' });
    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    expect(webview?.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=dark&useWebSocket=true#t=fresh-tok',
    );
  });

  it('mints a fresh authenticated URL on reload and waits for async mint after about:blank delay', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getHubUrl = jest
      .fn()
      .mockReturnValue('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=initial-tok');

    let resolveReloadMint!: (url: string) => void;
    mockHubManager.getAuthenticatedHubUrl = jest
      .fn()
      .mockResolvedValueOnce('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=open-tok')
      .mockImplementationOnce(
        () => new Promise<string>((resolve) => { resolveReloadMint = resolve; }),
      );

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );
    view.onload();
    await view.onOpen();
    await Promise.resolve();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=open-tok',
    );

    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );
    reloadCall[2]();
    expect(webview.getAttribute('src')).toBe('about:blank');

    // Timer expires before /auth/mint resolves: stay blank until minted URL arrives
    jest.advanceTimersByTime(100);
    expect(webview.getAttribute('src')).toBe('about:blank');

    resolveReloadMint('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=reload-tok');
    await Promise.resolve();
    await Promise.resolve();

    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=reload-tok',
    );
  });

  it('falls back to cached hub URL when token minting returns empty or rejects', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getHubUrl = jest
      .fn()
      .mockReturnValue('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=fallback-tok');
    mockHubManager.getAuthenticatedHubUrl = jest
      .fn()
      .mockResolvedValueOnce('')
      .mockRejectedValueOnce(new Error('mint failed'));

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );
    view.onload();
    await view.onOpen();
    await Promise.resolve();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=fallback-tok',
    );

    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );
    reloadCall[2]();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(100);
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=fallback-tok',
    );
  });

  it('ignores stale async mints after a newer reload or view close', async () => {
    mockApp.workspace.layoutReady = true;
    mockHubManager.isRunning = jest.fn().mockReturnValue(true);
    mockHubManager.getHubUrl = jest
      .fn()
      .mockReturnValue('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=initial-tok');

    const resolvers: Array<(url: string) => void> = [];
    mockHubManager.getAuthenticatedHubUrl = jest
      .fn()
      .mockResolvedValueOnce('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=open-tok')
      .mockImplementation(
        () => new Promise<string>((resolve) => { resolvers.push(resolve); }),
      );

    const view = new HubView(
      mockLeaf as WorkspaceLeaf,
      mockHubManager,
      () => '/usr/bin/agy',
      () => '/mock/vault',
      () => 4096,
      () => 'antigravity-obsidian',
    );
    view.onload();
    await view.onOpen();
    await Promise.resolve();
    await Promise.resolve();

    const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
    const reloadCall = (view.addAction as jest.Mock).mock.calls.find(
      (call) => call[0] === 'refresh-cw',
    );

    // First reload starts mint #1, then second reload supersedes it with mint #2
    reloadCall[2]();
    reloadCall[2]();
    jest.advanceTimersByTime(100);

    resolvers[0]('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=stale-reload');
    await Promise.resolve();
    await Promise.resolve();
    expect(webview.getAttribute('src')).toBe('about:blank');

    resolvers[1]('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=latest-reload');
    await Promise.resolve();
    await Promise.resolve();
    expect(webview.getAttribute('src')).toBe(
      'http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=latest-reload',
    );

    // Closing while a mint is in flight prevents updating the detached webview
    reloadCall[2]();
    await view.onClose();
    jest.advanceTimersByTime(100);
    resolvers[2]('http://127.0.0.1:4096/?section=test&hostTheme=light&useWebSocket=true#t=after-close');
    await Promise.resolve();
    await Promise.resolve();
    expect(webview.getAttribute('src')).toBe('about:blank');
  });

  describe('vault file link interception', () => {
    function extractBridgePrefix(script: string): string {
      const parsed = /"messagePrefix":"([^"]+)"/.exec(script);
      if (!parsed) {
        throw new Error('Could not find messagePrefix in injected script');
      }
      return parsed[1];
    }

    async function mountBridgeHubView(options?: {
      vaultPath?: string;
      getEnabled?: () => boolean;
      getUrl?: () => string;
    }) {
      mockApp.workspace.layoutReady = true;
      mockHubManager.isRunning = jest.fn().mockReturnValue(true);

      const view = new HubView(
        mockLeaf as WorkspaceLeaf,
        mockHubManager,
        () => '/usr/bin/agy',
        () => options?.vaultPath ?? '/mock/vault',
        () => 4096,
        () => 'antigravity-obsidian',
        () => '',
        () => false,
        () => '',
        options?.getEnabled ?? (() => true),
      );

      const listeners: Record<string, Array<(evt: any) => void>> = {};
      const origCreateEl = view.contentEl.createEl;
      view.contentEl.createEl = jest.fn((tag: string, opts?: any) => {
        const el = origCreateEl(tag, opts);
        if (tag === 'webview') {
          el.addEventListener = jest.fn((event: string, cb: (evt: any) => void) => {
            (listeners[event] ||= []).push(cb);
          });
          el.removeEventListener = jest.fn((event: string, cb: (evt: any) => void) => {
            listeners[event] = (listeners[event] || []).filter((fn) => fn !== cb);
          });
          el.executeJavaScript = jest.fn().mockResolvedValue(undefined);
          if (options?.getUrl) {
            el.getURL = options.getUrl;
          }
        }
        return el;
      });

      await view.onOpen();
      await Promise.resolve();

      const webview = view.contentEl.children.find((el: any) => el.tagName === 'WEBVIEW');
      const emit = (event: string, payload?: any) => {
        for (const cb of listeners[event] || []) cb(payload);
      };
      return { view, webview, emit };
    }

    it('injects link bridge on dom-ready and opens vault file in a new tab with 0-based line state', async () => {
      const noteFile = new TFile('Folder/Note 1.md');
      mockApp.vault.getAbstractFileByPath = jest.fn((p: string) => (p === 'Folder/Note 1.md' ? noteFile : null));
      const tabLeaf = { openFile: jest.fn().mockResolvedValue(undefined), getRoot: jest.fn() };
      mockApp.workspace.getLeaf = jest.fn().mockReturnValue(tabLeaf);

      const { webview, emit } = await mountBridgeHubView();
      emit('dom-ready');
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(1);
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/Folder/Note%201.md#L10-L15', newTab: false })}`,
      });
      await Promise.resolve();

      expect(mockApp.workspace.getLeaf).toHaveBeenCalledWith('tab');
      expect(tabLeaf.openFile).toHaveBeenCalledWith(noteFile, { active: true, eState: { line: 9 } });
      expect(mockApp.workspace.revealLeaf).toHaveBeenCalledWith(tabLeaf);
    });

    it('reuses an existing main-workspace FileView leaf unless newTab is true, ignores auxiliary views, and supports heading subpaths', async () => {
      const noteFile = new TFile('Guide.md');
      mockApp.vault.getAbstractFileByPath = jest.fn().mockReturnValue(noteFile);

      const sidebarView = new FileView(mockLeaf as WorkspaceLeaf);
      sidebarView.file = noteFile;
      const sidebarLeaf = {
        view: sidebarView,
        getRoot: () => ({ id: 'right-sidebar' }),
        openFile: jest.fn().mockResolvedValue(undefined),
      };
      const auxiliaryLeaf = {
        view: { file: noteFile, getViewType: () => 'localgraph' },
        isDeferred: false,
        getRoot: () => mockApp.workspace.rootSplit,
        getViewState: () => ({ type: 'localgraph', state: { file: 'Guide.md' } }),
        openFile: jest.fn().mockResolvedValue(undefined),
      };
      const mainView = new FileView(mockLeaf as WorkspaceLeaf);
      mainView.file = noteFile;
      const mainLeaf = {
        view: mainView,
        getRoot: () => mockApp.workspace.rootSplit,
        openFile: jest.fn().mockResolvedValue(undefined),
      };
      const newTabLeaf = { openFile: jest.fn().mockResolvedValue(undefined), getRoot: () => mockApp.workspace.rootSplit };
      mockApp.workspace.iterateAllLeaves = jest.fn((cb: (leaf: any) => void) => {
        cb(sidebarLeaf);
        cb(auxiliaryLeaf);
        cb(mainLeaf);
      });
      mockApp.workspace.getLeaf = jest.fn().mockReturnValue(newTabLeaf);

      const { webview, emit } = await mountBridgeHubView();
      emit('dom-ready');
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/Guide.md#Overview', newTab: false })}`,
      });
      await Promise.resolve();
      expect(sidebarLeaf.openFile).not.toHaveBeenCalled();
      expect(auxiliaryLeaf.openFile).not.toHaveBeenCalled();
      expect(mainLeaf.openFile).toHaveBeenCalledWith(noteFile, { active: true, eState: { subpath: '#Overview' } });
      expect(mockApp.workspace.getLeaf).not.toHaveBeenCalled();

      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/Guide.md', newTab: true })}`,
      });
      await Promise.resolve();
      expect(mockApp.workspace.getLeaf).toHaveBeenCalledWith('tab');
      expect(newTabLeaf.openFile).toHaveBeenCalledWith(noteFile, { active: true });
    });

    it('falls back to case-insensitive vault lookup on Windows and notifies if missing or folder', async () => {
      const realFile = new TFile('Notes/DailyNote.md');
      mockApp.vault.getAbstractFileByPath = jest.fn().mockReturnValue(null);
      mockApp.vault.getFiles = jest.fn().mockReturnValue([realFile]);
      const tabLeaf = { openFile: jest.fn().mockResolvedValue(undefined) };
      mockApp.workspace.getLeaf = jest.fn().mockReturnValue(tabLeaf);

      const { webview, emit } = await mountBridgeHubView({ vaultPath: 'C:\\Users\\Alice\\Vault' });
      emit('dom-ready');
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///c%3A/users/alice/vault/notes/dailynote.md', newTab: false })}`,
      });
      await Promise.resolve();
      expect(tabLeaf.openFile).toHaveBeenCalledWith(realFile, { active: true });

      mockApp.vault.getFiles = jest.fn().mockReturnValue([]);
      (Notice as unknown as jest.Mock).mockClear();
      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///C:/Users/Alice/Vault/Missing.md', newTab: false })}`,
      });
      await Promise.resolve();
      expect(Notice).toHaveBeenCalledTimes(1);

      mockApp.vault.getAbstractFileByPath = jest.fn().mockReturnValue(new TFolder('Notes'));
      (Notice as unknown as jest.Mock).mockClear();
      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///C:/Users/Alice/Vault/Notes', newTab: false })}`,
      });
      await Promise.resolve();
      expect(Notice).toHaveBeenCalledTimes(1);
    });

    it('ignores invalid nonces, non-vault URIs, and disabled state, and syncs live without reloading src', async () => {
      let enabled = true;
      const { view, webview, emit } = await mountBridgeHubView({ getEnabled: () => enabled });
      const initialSrc = webview.getAttribute('src');
      emit('dom-ready');
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      emit('console-message', {
        message: `__OBSIDIAN_AGY_OPEN_FILE__:badnonce:${JSON.stringify({ uri: 'file:///mock/vault/a.md', newTab: false })}`,
      });
      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///other/vault/a.md', newTab: false })}`,
      });
      expect(mockApp.workspace.getLeaf).not.toHaveBeenCalled();

      enabled = false;
      view.syncFileLinkInterception();
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(2);
      expect(webview.getAttribute('src')).toBe(initialSrc);

      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/a.md', newTab: false })}`,
      });
      expect(mockApp.workspace.getLeaf).not.toHaveBeenCalled();
    });

    it('skips injecting bridge on untrusted URLs (about:blank or external origins)', async () => {
      let currentWebviewUrl = 'about:blank';
      const { webview, emit } = await mountBridgeHubView({ getUrl: () => currentWebviewUrl });

      emit('dom-ready');
      expect(webview.executeJavaScript).not.toHaveBeenCalled();

      currentWebviewUrl = 'https://accounts.google.com/o/oauth2/auth';
      emit('dom-ready');
      expect(webview.executeJavaScript).not.toHaveBeenCalled();

      currentWebviewUrl = 'http://127.0.0.1:4096/c/conv-1';
      emit('dom-ready');
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(1);
    });

    it('reuses deferred leaves via getViewState and catches openFile rejections with a Notice', async () => {
      const noteFile = new TFile('Deferred.md');
      mockApp.vault.getAbstractFileByPath = jest.fn().mockReturnValue(noteFile);

      const deferredLeaf = {
        view: { getViewType: () => 'markdown' },
        isDeferred: true,
        getRoot: () => mockApp.workspace.rootSplit,
        getViewState: () => ({ type: 'markdown', state: { file: 'Deferred.md' } }),
        openFile: jest.fn().mockRejectedValueOnce(new Error('cannot open')).mockResolvedValueOnce(undefined),
        detach: jest.fn(),
      };
      mockApp.workspace.iterateAllLeaves = jest.fn((cb: (leaf: any) => void) => cb(deferredLeaf));

      const { webview, emit } = await mountBridgeHubView();
      emit('dom-ready');
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      (Notice as unknown as jest.Mock).mockClear();
      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/Deferred.md', newTab: false })}`,
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(mockApp.workspace.getLeaf).not.toHaveBeenCalled();
      expect(deferredLeaf.openFile).toHaveBeenCalledTimes(1);
      expect(deferredLeaf.detach).not.toHaveBeenCalled();
      expect(Notice).toHaveBeenCalledTimes(1);
    });

    it('detaches newly created tab if openFile rejects', async () => {
      const noteFile = new TFile('Broken.md');
      mockApp.vault.getAbstractFileByPath = jest.fn().mockReturnValue(noteFile);

      const failingNewLeaf = {
        openFile: jest.fn().mockRejectedValue(new Error('disk error')),
        detach: jest.fn(),
      };
      mockApp.workspace.getLeaf = jest.fn().mockReturnValue(failingNewLeaf);

      const { webview, emit } = await mountBridgeHubView();
      emit('dom-ready');
      const prefix = extractBridgePrefix(webview.executeJavaScript.mock.calls[0][0]);

      (Notice as unknown as jest.Mock).mockClear();
      emit('console-message', {
        message: `${prefix}${JSON.stringify({ uri: 'file:///mock/vault/Broken.md', newTab: true })}`,
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(failingNewLeaf.openFile).toHaveBeenCalledTimes(1);
      expect(failingNewLeaf.detach).toHaveBeenCalledTimes(1);
      expect(Notice).toHaveBeenCalledTimes(1);
    });

    it('guards syncFileLinkInterception before dom-ready and catches synchronous webview throws', async () => {
      const throwingGetUrl = jest.fn(() => {
        throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.');
      });
      const { view, webview, emit } = await mountBridgeHubView({ getUrl: throwingGetUrl });

      // Before dom-ready: returns early without touching getURL or executeJavaScript
      expect(() => view.syncFileLinkInterception()).not.toThrow();
      expect(throwingGetUrl).not.toHaveBeenCalled();
      expect(webview.executeJavaScript).not.toHaveBeenCalled();

      // Synchronous getURL() throw after dom-ready is caught
      emit('dom-ready');
      expect(throwingGetUrl).toHaveBeenCalledTimes(1);
      expect(webview.executeJavaScript).not.toHaveBeenCalled();

      // Synchronous executeJavaScript() throw is caught and does not mark bridge as injected
      throwingGetUrl.mockReturnValue('http://127.0.0.1:4096/c/conv-1');
      webview.executeJavaScript = jest.fn(() => {
        throw new Error('WebView destroyed');
      });
      expect(() => view.syncFileLinkInterception()).not.toThrow();
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(1);
    });

    it('skips guest injection when disabled by default and injects only once enabled', async () => {
      let enabled = false;
      const { view, webview, emit } = await mountBridgeHubView({ getEnabled: () => enabled });
      const initialSrc = webview.getAttribute('src');

      emit('dom-ready');
      expect(webview.executeJavaScript).not.toHaveBeenCalled();

      enabled = true;
      view.syncFileLinkInterception();
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(1);

      enabled = false;
      view.syncFileLinkInterception();
      expect(webview.executeJavaScript).toHaveBeenCalledTimes(2);
      expect(webview.getAttribute('src')).toBe(initialSrc);
    });
  });
});
