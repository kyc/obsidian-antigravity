import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import {
  ensureDefaultProjectId,
  ensureProfileAuth,
  ensureProfileInitialized,
  ensureProfileOnboarding,
  ensureProfileSettings,
  ensureVaultProject,
  getHubDiscoveryFilePath,
  getHubInstanceFilePath,
  loadHubDiscoveryMetadata,
  loadHubInstanceMetadata,
  pathToFolderUri,
  removeHubInstanceMetadata,
  saveHubInstanceMetadata,
} from '../../../src/core/AgyProfile';

describe('AgyProfile', () => {
  describe('ensureProfileAuth', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-auth-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('returns false when no source token exists', () => {
      const result = ensureProfileAuth('my-profile', tmpDir);
      expect(result).toBe(false);
    });

    it('copies token from antigravity-cli if target token is missing', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'dummy-token-cli');

      const result = ensureProfileAuth('test-obsidian', tmpDir);
      expect(result).toBe(true);

      const targetTokenPath = path.join(tmpDir, '.gemini', 'test-obsidian', 'antigravity-oauth-token');
      expect(fs.existsSync(targetTokenPath)).toBe(true);
      expect(fs.readFileSync(targetTokenPath, 'utf8')).toBe('dummy-token-cli');
    });

    it('preserves existing target token without overwriting', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'source-token');

      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetTokenPath = path.join(targetDir, 'antigravity-oauth-token');
      fs.writeFileSync(targetTokenPath, 'existing-token');

      const result = ensureProfileAuth('test-obsidian', tmpDir);
      expect(result).toBe(true);
      expect(fs.readFileSync(targetTokenPath, 'utf8')).toBe('existing-token');
    });

    it('sanitizes profile parameter preventing path traversal', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'secret-token');

      // Attempt path traversal with ../
      const result = ensureProfileAuth('../../victim', tmpDir);
      expect(result).toBe(true);

      // Traversal was sanitized to 'victim', so token was written inside .gemini/victim, NOT outside
      expect(fs.existsSync(path.join(tmpDir, 'victim'))).toBe(false);
      expect(fs.existsSync(path.join(tmpDir, '.gemini', 'victim', 'antigravity-oauth-token'))).toBe(true);
    });

    it('refreshes stale target token when source token has a newer mtime', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      const srcTokenPath = path.join(cliDir, 'antigravity-oauth-token');
      fs.writeFileSync(srcTokenPath, 'fresh-token-v2');

      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetTokenPath = path.join(targetDir, 'antigravity-oauth-token');
      fs.writeFileSync(targetTokenPath, 'expired-token-v1');

      // Backdate target token and set source token newer
      const oldTime = new Date(Date.now() - 60_000);
      const newTime = new Date(Date.now() - 1_000);
      fs.utimesSync(targetTokenPath, oldTime, oldTime);
      fs.utimesSync(srcTokenPath, newTime, newTime);

      const result = ensureProfileAuth('test-obsidian', tmpDir);
      expect(result).toBe(true);
      expect(fs.readFileSync(targetTokenPath, 'utf8')).toBe('fresh-token-v2');
      if (process.platform !== 'win32') {
        expect(fs.statSync(targetTokenPath).mode & 0o777).toBe(0o600);
      }
    });

    it('re-syncs token when target token file exists but is empty', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'valid-token');

      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetTokenPath = path.join(targetDir, 'antigravity-oauth-token');
      fs.writeFileSync(targetTokenPath, '');

      const result = ensureProfileAuth('test-obsidian', tmpDir);
      expect(result).toBe(true);
      expect(fs.readFileSync(targetTokenPath, 'utf8')).toBe('valid-token');
    });

    it('returns true for antigravity-cli profile when its own token exists and false when missing', () => {
      expect(ensureProfileAuth('antigravity-cli', tmpDir)).toBe(false);

      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'cli-own-token');

      expect(ensureProfileAuth('antigravity-cli', tmpDir)).toBe(true);
    });

    it('syncs antigravity-oauth-token-unified when missing and refreshes when newer', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      const srcUnified = path.join(cliDir, 'antigravity-oauth-token-unified');
      fs.writeFileSync(srcUnified, 'unified-v1');

      expect(ensureProfileAuth('test-obsidian', tmpDir)).toBe(true);
      const targetUnified = path.join(tmpDir, '.gemini', 'test-obsidian', 'antigravity-oauth-token-unified');
      expect(fs.readFileSync(targetUnified, 'utf8')).toBe('unified-v1');

      const oldTime = new Date(Date.now() - 60_000);
      const newTime = new Date(Date.now() - 1_000);
      fs.writeFileSync(srcUnified, 'unified-v2');
      fs.utimesSync(targetUnified, oldTime, oldTime);
      fs.utimesSync(srcUnified, newTime, newTime);

      expect(ensureProfileAuth('test-obsidian', tmpDir)).toBe(true);
      expect(fs.readFileSync(targetUnified, 'utf8')).toBe('unified-v2');
      if (process.platform !== 'win32') {
        expect(fs.statSync(targetUnified).mode & 0o777).toBe(0o600);
      }
    });

    it('returns true for antigravity-cli profile when only the unified token exists', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token-unified'), 'cli-unified-token');

      expect(ensureProfileAuth('antigravity-cli', tmpDir)).toBe(true);
    });

    it('syncs both legacy and unified token files independently when both exist', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token'), 'legacy-token');
      fs.writeFileSync(path.join(cliDir, 'antigravity-oauth-token-unified'), 'unified-token');

      expect(ensureProfileAuth('test-obsidian', tmpDir)).toBe(true);
      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      expect(fs.readFileSync(path.join(targetDir, 'antigravity-oauth-token'), 'utf8')).toBe('legacy-token');
      expect(fs.readFileSync(path.join(targetDir, 'antigravity-oauth-token-unified'), 'utf8')).toBe('unified-token');
    });
  });

  describe('ensureProfileOnboarding', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-onboarding-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('creates antigravity_state.pbtxt with completed onboarding if missing', () => {
      const result = ensureProfileOnboarding('test-obsidian', tmpDir);
      expect(result).toBe(true);

      const targetFile = path.join(tmpDir, '.gemini', 'test-obsidian', 'antigravity_state.pbtxt');
      expect(fs.existsSync(targetFile)).toBe(true);
      const content = fs.readFileSync(targetFile, 'utf8');
      expect(content).toContain('agent_onboarding_completed:  AGENT_ONBOARDING_STATE_COMPLETED');
    });

    it('patches existing state file if onboarding was not completed', () => {
      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetFile = path.join(targetDir, 'antigravity_state.pbtxt');
      fs.writeFileSync(targetFile, 'some_other_field: 123\n');

      const result = ensureProfileOnboarding('test-obsidian', tmpDir);
      expect(result).toBe(true);

      const content = fs.readFileSync(targetFile, 'utf8');
      expect(content).toContain('agent_onboarding_completed:  AGENT_ONBOARDING_STATE_COMPLETED');
    });

    it('preserves state file if already completed', () => {
      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetFile = path.join(targetDir, 'antigravity_state.pbtxt');
      const existing = 'custom_field: abc\nagent_onboarding_completed:  AGENT_ONBOARDING_STATE_COMPLETED\n';
      fs.writeFileSync(targetFile, existing);

      const result = ensureProfileOnboarding('test-obsidian', tmpDir);
      expect(result).toBe(true);

      const content = fs.readFileSync(targetFile, 'utf8');
      expect(content).toBe(existing);
    });
  });

  describe('ensureVaultProject', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-project-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('creates project file matching vault name and folder uri with path hash', () => {
      const vaultPath = '/home/user/ObsidianVault';
      const projectId = ensureVaultProject(vaultPath, tmpDir);

      expect(projectId).toMatch(/^obsidian-obsidianvault-[a-f0-9]{8}$/);

      const projectFile = path.join(tmpDir, '.gemini', 'config', 'projects', `${projectId}.json`);
      expect(fs.existsSync(projectFile)).toBe(true);

      const data = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
      expect(data.id).toBe(projectId);
      expect(data.name).toBe('ObsidianVault');
      expect(data.projectResources.resources[0].gitFolder.folderUri).toBe(pathToFolderUri(vaultPath));
    });

    it('generates distinct project IDs for different vault paths with the same folder name', () => {
      const path1 = '/home/user/work/vault';
      const path2 = '/home/user/personal/vault';

      const id1 = ensureVaultProject(path1, tmpDir);
      const id2 = ensureVaultProject(path2, tmpDir);

      expect(id1).not.toBe(id2);
      expect(id1).toMatch(/^obsidian-vault-[a-f0-9]{8}$/);
      expect(id2).toMatch(/^obsidian-vault-[a-f0-9]{8}$/);
    });

    it('preserves existing settings when project file already exists', () => {
      const vaultPath = '/home/user/ObsidianVault';
      const projectId = ensureVaultProject(vaultPath, tmpDir);
      const projectFile = path.join(tmpDir, '.gemini', 'config', 'projects', `${projectId}.json`);

      // Write custom settings
      const original = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
      original.settings = { artifactReviewMode: 'ARTIFACT_REVIEW_MODE_TURBO', customKey: true };
      fs.writeFileSync(projectFile, JSON.stringify(original, null, 2), 'utf8');

      // Re-run ensureVaultProject
      ensureVaultProject(vaultPath, tmpDir);

      const updated = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
      expect(updated.settings).toEqual({
        artifactReviewMode: 'ARTIFACT_REVIEW_MODE_TURBO',
        autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_AUTO',
        customKey: true,
      });
    });

    it('preserves existing top-level fields like permissionGrants', () => {
      const vaultPath = '/home/user/ObsidianVault';
      const projectId = ensureVaultProject(vaultPath, tmpDir);
      const projectFile = path.join(tmpDir, '.gemini', 'config', 'projects', `${projectId}.json`);

      // Pre-seed project file with permissionGrants (simulating hub or previous session)
      const existing = {
        id: projectId,
        name: 'ObsidianVault',
        permissionGrants: [
          { permission: 'command(python3 *)' },
          { permission: 'command(obsidian *)' },
        ],
        v2Migrated: true,
      };
      fs.writeFileSync(projectFile, JSON.stringify(existing, null, 2), 'utf8');

      ensureVaultProject(vaultPath, tmpDir);

      const updated = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
      expect(updated.permissionGrants).toEqual([
        { permission: 'command(python3 *)' },
        { permission: 'command(obsidian *)' },
      ]);
      expect(updated.v2Migrated).toBe(true);
      expect(updated.projectResources.resources[0].gitFolder.folderUri).toBe(pathToFolderUri(vaultPath));
    });
  });

  describe('ensureDefaultProjectId', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-default-proj-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('writes default_project_id.txt in profile cache directory', () => {
      ensureDefaultProjectId('test-profile', 'obsidian-myvault', tmpDir);

      const targetFile = path.join(tmpDir, '.gemini', 'test-profile', 'cache', 'default_project_id.txt');
      expect(fs.existsSync(targetFile)).toBe(true);
      expect(fs.readFileSync(targetFile, 'utf8')).toBe('obsidian-myvault');
    });
  });

  describe('ensureProfileSettings', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-settings-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('returns false for antigravity-cli profile', () => {
      expect(ensureProfileSettings('antigravity-cli', undefined, tmpDir)).toBe(false);
    });

    it('creates settings.json and adds normalized vaultPath to trustedWorkspaces', () => {
      const vaultPath = '/home/user/ObsidianVault';
      const result = ensureProfileSettings('test-obsidian', vaultPath, tmpDir);
      expect(result).toBe(true);

      const targetFile = path.join(tmpDir, '.gemini', 'test-obsidian', 'settings.json');
      expect(fs.existsSync(targetFile)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      expect(parsed.trustedWorkspaces).toContain(path.resolve(vaultPath));
      expect(parsed.permissions).toBeUndefined();
    });

    it('does not copy or backfill permissions from CLI candidate sources', () => {
      const cliDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(
        path.join(cliDir, 'settings.json'),
        JSON.stringify({ permissions: { allow: ['command(git *)', 'command(python3 *)'] } }),
      );

      ensureProfileSettings('test-obsidian', undefined, tmpDir);

      const targetFile = path.join(tmpDir, '.gemini', 'test-obsidian', 'settings.json');
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      expect(parsed.permissions).toBeUndefined();
    });

    it('strips existing permissions from profile settings to preserve restricted mode', () => {
      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, 'settings.json'),
        JSON.stringify({
          permissions: { allow: ['command(node)', 'command(python3)'] },
          customSetting: true,
        }),
      );

      ensureProfileSettings('test-obsidian', undefined, tmpDir);

      const parsed = JSON.parse(fs.readFileSync(path.join(targetDir, 'settings.json'), 'utf8'));
      expect(parsed.permissions).toBeUndefined();
      expect(parsed.customSetting).toBe(true);
    });

    it('does not duplicate existing trustedWorkspaces', () => {
      const vaultPath = '/home/user/ObsidianVault';
      const normalized = path.resolve(vaultPath);
      const targetDir = path.join(tmpDir, '.gemini', 'test-obsidian');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, 'settings.json'),
        JSON.stringify({ trustedWorkspaces: [normalized] }),
      );

      ensureProfileSettings('test-obsidian', vaultPath, tmpDir);

      const targetFile = path.join(targetDir, 'settings.json');
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      expect(parsed.trustedWorkspaces).toEqual([normalized]);
    });
  });

  describe('Hub instance metadata persistence', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-meta-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('saves, loads, and removes hub-instance.json correctly', () => {
      const metadata = {
        pid: 12345,
        port: 41920,
        profile: 'test-profile',
        vaultPath: '/home/user/vault',
        dangerouslySkipPermissions: true,
        startedAt: Date.now(),
      };

      saveHubInstanceMetadata('test-profile', metadata, tmpDir);

      const loaded = loadHubInstanceMetadata('test-profile', tmpDir);
      expect(loaded).toEqual(metadata);

      removeHubInstanceMetadata('test-profile', tmpDir);
      expect(loadHubInstanceMetadata('test-profile', tmpDir)).toBeNull();
    });

    it('returns null if hub-instance.json contains invalid format', () => {
      const filePath = getHubInstanceFilePath('test-profile', tmpDir);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify({ pid: 'not-a-number' }));

      expect(loadHubInstanceMetadata('test-profile', tmpDir)).toBeNull();
    });

    it('returns null if hub-instance.json is not valid JSON', () => {
      const filePath = getHubInstanceFilePath('test-profile', tmpDir);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, 'not json');

      expect(loadHubInstanceMetadata('test-profile', tmpDir)).toBeNull();
    });
  });

  describe('Hub daemon discovery metadata', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-discovery-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('loads valid daemon/hub_<port>.json with sanitized profile and rejects stale or malformed entries', () => {
      const filePath = getHubDiscoveryFilePath('../../win-profile!', 51418, tmpDir);
      expect(filePath).toBe(path.join(tmpDir, '.gemini', 'win-profile', 'daemon', 'hub_51418.json'));

      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(
        filePath,
        JSON.stringify({ pid: 18552, httpPort: 51418, csrfToken: '  csrf-uuid-1234  ' }),
      );
      expect(loadHubDiscoveryMetadata('../../win-profile!', 51418, 18552, tmpDir)).toEqual({
        pid: 18552,
        httpPort: 51418,
        csrfToken: 'csrf-uuid-1234',
      });

      // Mismatched expectedPid and invalid port numbers
      expect(loadHubDiscoveryMetadata('win-profile', 51418, 22222, tmpDir)).toBeNull();
      expect(loadHubDiscoveryMetadata('win-profile', 0, 18552, tmpDir)).toBeNull();
      expect(loadHubDiscoveryMetadata('win-profile', 70000, 18552, tmpDir)).toBeNull();

      // Mismatched httpPort, non-positive pid, empty or CR/LF csrfToken
      for (const bad of [
        { pid: 22222, httpPort: 9999, csrfToken: 'csrf-tok' },
        { pid: 0, httpPort: 51418, csrfToken: 'csrf-tok' },
        { pid: 22222, httpPort: 51418, csrfToken: '   ' },
        { pid: 22222, httpPort: 51418, csrfToken: 'bad\r\ntoken' },
      ]) {
        fs.writeFileSync(filePath, JSON.stringify(bad));
        expect(loadHubDiscoveryMetadata('win-profile', 51418, undefined, tmpDir)).toBeNull();
      }
    });
  });

  describe('pathToFolderUri', () => {
    it('formats paths to valid file URIs with forward slashes', () => {
      const uri = pathToFolderUri('/home/user/vault');
      expect(uri).toMatch(/^file:\/\/\//);
      expect(uri).not.toContain('\\');
    });

    it('formats Windows drive paths with file:/// and forward slashes', () => {
      if (process.platform === 'win32') {
        const testPath = 'C:\\Users\\Sunny\\Vault';
        expect(pathToFolderUri(testPath)).toBe('file:///C:/Users/Sunny/Vault');
      }
    });

    it('percent-encodes spaces, #, ?, %, and non-ASCII characters per RFC 8089', () => {
      const rawPath = path.join('/home/user', 'Notes #1?100%', '日本語 Vault');
      const uri = pathToFolderUri(rawPath);

      expect(uri).toMatch(/^file:\/\/\//);
      expect(uri).toContain('Notes%20%231%3F100%25');
      expect(uri).toContain('%E6%97%A5%E6%9C%AC%E8%AA%9E%20Vault');
      expect(fileURLToPath(uri)).toBe(path.resolve(rawPath));
    });
  });
});
