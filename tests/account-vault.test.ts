import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enrichAccountsWithQuota } from '../src/server/account-quota';
import {
  AccountVault,
  parseKeychainPayload
} from '../src/server/account-vault';
import { QuotaTracker } from '../src/server/quota-tracker';

describe('AccountVault Unit Tests', () => {
  let tempDir: string;
  let fakeAppStoragePath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-vault-test-'));
    fakeAppStoragePath = path.join(tempDir, 'app_storage.json');
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  test('parseKeychainPayload parses raw JSON and go-keyring-base64', () => {
    expect(parseKeychainPayload('')).toBeNull();
    expect(parseKeychainPayload('invalid json')).toBeNull();

    // Plain JSON
    const plainJson = JSON.stringify({ id_token_email: 'user1@example.com', token: 'xyz' });
    const parsed1 = parseKeychainPayload(plainJson);
    expect(parsed1?.email).toBe('user1@example.com');
    expect(parsed1?.payload).toBe(plainJson);

    // Base64 JSON with go-keyring-base64: prefix
    const b64Json = 'go-keyring-base64:' + Buffer.from(plainJson).toString('base64');
    const parsed2 = parseKeychainPayload(b64Json);
    expect(parsed2?.email).toBe('user1@example.com');
    expect(parsed2?.payload).toBe(b64Json);
  });

  test('saveCurrentAccount captures credential and lists accounts correctly', () => {
    const fakePayload =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'alice@example.com', token: 'tok_alice' })).toString('base64');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': fakePayload
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        // args: ['add-generic-password', '-U', '-s', 'gemini', '-a', 'antigravity', '-w', payload]
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        const key = `${args[sIdx + 1]}:${args[aIdx + 1]}`;
        fakeKeychainStorage[key] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      execKeychainCmd: mockExec
    });

    const res = vault.saveCurrentAccount();
    expect(res.success).toBe(true);
    expect(res.email).toBe('alice@example.com');

    const list1 = vault.listAccounts();
    expect(list1.currentEmail).toBe('alice@example.com');
    expect(list1.accounts.length).toBe(1);
    expect(list1.accounts[0].email).toBe('alice@example.com');
    expect(list1.accounts[0].isCurrent).toBe(true);
  });

  test('switchAccount updates Keychain and app_storage.json atomically', () => {
    const payloadA =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'a@example.com', token: 'tok_a' })).toString('base64');
    const payloadB =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'b@example.com', token: 'tok_b' })).toString('base64');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': payloadA
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        // args: ['add-generic-password', '-U', '-s', 'gemini', '-a', 'antigravity', '-w', payload]
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        const key = `${args[sIdx + 1]}:${args[aIdx + 1]}`;
        fakeKeychainStorage[key] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    fs.writeFileSync(fakeAppStoragePath, JSON.stringify({ 'agy.onboarding.lastLoginUsername': 'a@example.com' }));

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      execKeychainCmd: mockExec
    });

    // 1. Save A
    vault.saveCurrentAccount();

    // 2. Simulate user switching to B in CLI/App
    fakeKeychainStorage['gemini:antigravity'] = payloadB;
    vault.saveCurrentAccount();

    expect(vault.listAccounts().accounts.length).toBe(2);

    // 3. Switch back to A
    const switchRes = vault.switchAccount('a@example.com');
    expect(switchRes.success).toBe(true);
    expect(switchRes.email).toBe('a@example.com');

    // Verify keychain has payloadA
    expect(fakeKeychainStorage['gemini:antigravity']).toBe(payloadA);

    // Verify app_storage.json is updated to A
    const appStorage = JSON.parse(fs.readFileSync(fakeAppStoragePath, 'utf8'));
    expect(appStorage['agy.onboarding.lastLoginUsername']).toBe('a@example.com');

    // 4. Delete account
    vault.deleteAccount('b@example.com');
    const remaining = vault.listAccounts().accounts;
    expect(remaining.length).toBe(1);
    expect(remaining[0].email).toBe('a@example.com');
  });

  test('syncProfile enriches account with avatarUrl, isPro, and displayName', () => {
    const payload =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'kosuzu@example.com', token: 'tok_k' })).toString('base64');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': payload
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        return fakeKeychainStorage['gemini:antigravity'];
      }
      return '';
    };

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      execKeychainCmd: mockExec
    });

    vault.saveCurrentAccount();

    const changed = vault.syncProfile({
      email: 'kosuzu@example.com',
      displayName: '徒町小鈴',
      avatarUrl: 'data:image/jpeg;base64,mockdata',
      isPro: true,
      planName: 'Pro',
      userTierName: 'Google AI Pro · Trial'
    });

    expect(changed).toBe(true);

    const accounts = vault.listAccounts().accounts;
    expect(accounts[0].displayName).toBe('徒町小鈴');
    expect(accounts[0].avatarUrl).toBe('data:image/jpeg;base64,mockdata');
    expect(accounts[0].isPro).toBe(true);
    expect(accounts[0].planName).toBe('Pro');
    expect(accounts[0].userTierName).toBe('Google AI Pro · Trial');
  });

  test('tracks isolated App and CLI accounts via cli.log and supports targeted/both switching', () => {
    const payloadApp =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'app@example.com', token: 'tok_app' })).toString('base64');
    const fakeCliLogPath = path.join(tempDir, 'cli.log');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': payloadApp
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        const acct = args[aIdx + 1];
        if (acct === 'antigrav_cli') {
          throw new Error('Keychain ACL denied');
        }
        const key = `${args[sIdx + 1]}:${acct}`;
        fakeKeychainStorage[key] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    fs.writeFileSync(
      fakeCliLogPath,
      [
        'I1126 13:12:02.098226 268 server_oauth.go:221] applyAuthResult: email=cli-only@example.com, authMethod=consumer',
        'I1126 13:12:02.098428 268 server_oauth.go:226] OAuth: authenticated successfully as cli-only@example.com'
      ].join('\n')
    );

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      cliLogPath: fakeCliLogPath,
      allowCliKeychainRead: false,
      execKeychainCmd: mockExec
    });

    const list = vault.listAccounts();
    expect(list.appCurrentEmail).toBe('app@example.com');
    expect(list.cliCurrentEmail).toBe('cli-only@example.com');
    expect(list.currentEmail).toBe('app@example.com');

    const appAcc = list.accounts.find((a) => a.email === 'app@example.com');
    const cliAcc = list.accounts.find((a) => a.email === 'cli-only@example.com');
    expect(appAcc?.activeClients).toEqual(['app']);
    expect(appAcc?.hasCredential).toBe(true);
    expect(cliAcc?.activeClients).toEqual(['cli']);
    expect(cliAcc?.hasCredential).toBe(false);

    // Partial success when 'both' hits ACL on CLI slot
    const bothRes = vault.switchAccount('app@example.com', 'both');
    expect(bothRes.success).toBe(true);
    expect(bothRes.switchedTargets).toEqual(['app']);
    expect(bothRes.failedTargets?.[0].target).toBe('cli');

    // Read-only CLI account cannot be switched to App
    expect(() => vault.switchAccount('cli-only@example.com', 'app')).toThrow();
  });

  test('switchAccount with target="cli" writes to gemini:antigrav_cli without touching app or acp slots', () => {
    const payloadApp =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'app@example.com', token: 'tok_app' })).toString('base64');
    const payloadCli =
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: 'cli@example.com', token: 'tok_cli' })).toString('base64');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': payloadApp,
      'gemini:antigrav_cli': payloadCli,
      'gemini:antigravity-acp': 'acp_untouched'
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        fakeKeychainStorage[`${args[sIdx + 1]}:${args[aIdx + 1]}`] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      allowCliKeychainRead: true,
      execKeychainCmd: mockExec
    });

    const listed = vault.listAccounts();
    expect(listed.appCurrentEmail).toBe('app@example.com');
    expect(listed.cliCurrentEmail).toBe('cli@example.com');

    const res = vault.switchAccount('app@example.com', 'cli');
    expect(res.success).toBe(true);
    expect(res.switchedTargets).toEqual(['cli']);
    expect(fakeKeychainStorage['gemini:antigrav_cli']).toBe(payloadApp);
    expect(fakeKeychainStorage['gemini:antigravity']).toBe(payloadApp);
    expect(fakeKeychainStorage['gemini:antigravity-acp']).toBe('acp_untouched');
  });

  test('switchAccount snapshots refreshed outgoing Keychain payload before overwriting', () => {
    const makePayload = (email: string, tok: string) =>
      'go-keyring-base64:' +
      Buffer.from(JSON.stringify({ id_token_email: email, token: tok })).toString('base64');

    const payloadAOld = makePayload('a@example.com', 'tok_a_old');
    const payloadARefreshed = makePayload('a@example.com', 'tok_a_refreshed');
    const payloadB = makePayload('b@example.com', 'tok_b');

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity': payloadAOld
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        fakeKeychainStorage[`${args[sIdx + 1]}:${args[aIdx + 1]}`] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      execKeychainCmd: mockExec
    });

    vault.saveCurrentAccount();
    fakeKeychainStorage['gemini:antigravity'] = payloadB;
    vault.saveCurrentAccount();
    vault.switchAccount('a@example.com', 'app');

    // Simulate background LS token refresh on A while active, then switch directly to B
    fakeKeychainStorage['gemini:antigravity'] = payloadARefreshed;
    vault.switchAccount('b@example.com', 'app');
    expect(fakeKeychainStorage['gemini:antigravity']).toBe(payloadB);

    // Switching back to A should restore the refreshed payload, not the stale one
    vault.switchAccount('a@example.com', 'app');
    expect(fakeKeychainStorage['gemini:antigravity']).toBe(payloadARefreshed);
  });

  test('listAccounts orders App first, CLI second, and remaining accounts by savedAt ascending', () => {
    const makePayload = (email: string) =>
      'go-keyring-base64:' + Buffer.from(JSON.stringify({ id_token_email: email, token: `tok_${email}` })).toString('base64');

    const fakeKeychainStorage: Record<string, string> = {};
    const fakeCliLogPath = path.join(tempDir, 'cli.log');

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const key = `${args[2]}:${args[4]}`;
        const val = fakeKeychainStorage[key];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        fakeKeychainStorage[`${args[sIdx + 1]}:${args[aIdx + 1]}`] = args[wIdx + 1];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    fs.writeFileSync(
      fakeCliLogPath,
      'I1126 13:12:02.098428 268 server_oauth.go:226] OAuth: authenticated successfully as cli@example.com\n'
    );

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      cliLogPath: fakeCliLogPath,
      allowCliKeychainRead: false,
      execKeychainCmd: mockExec
    });

    // Seed vault with explicit savedAt/lastUsedAt timestamps
    fs.writeFileSync(
      vault.getVaultPath(),
      JSON.stringify({
        version: 1,
        accounts: {
          'older@example.com': {
            email: 'older@example.com',
            savedAt: 100,
            lastUsedAt: 150,
            keychainPayload: makePayload('older@example.com')
          },
          'newer@example.com': {
            email: 'newer@example.com',
            savedAt: 200,
            lastUsedAt: 999,
            keychainPayload: makePayload('newer@example.com')
          },
          'app@example.com': {
            email: 'app@example.com',
            savedAt: 300,
            lastUsedAt: 300,
            keychainPayload: makePayload('app@example.com')
          },
          'cli@example.com': {
            email: 'cli@example.com',
            savedAt: 400,
            lastUsedAt: 400,
            keychainPayload: makePayload('cli@example.com')
          }
        }
      })
    );
    fakeKeychainStorage['gemini:antigravity'] = makePayload('app@example.com');

    const listed = vault.listAccounts();
    expect(listed.accounts.map((a) => a.email)).toEqual([
      'app@example.com',
      'cli@example.com',
      'older@example.com',
      'newer@example.com'
    ]);
  });

  test('enrichAccountsWithQuota attaches live and calibrated quota without history bloat', () => {
    const qt = new QuotaTracker({ storageDir: tempDir });
    qt.setLatestUserStatusForTesting({
      userStatus: {
        email: 'app@example.com',
        planStatus: { planInfo: { planName: 'Pro' } }
      }
    });
    qt.setLatestQuotaSummaryForTesting({
      response: {
        groups: [
          {
            displayName: 'Claude',
            buckets: [
              { bucketId: '5h', displayName: '5h', window: '5h', remainingFraction: 0.72, resetTime: new Date(Date.now() + 3600_000).toISOString() },
              { bucketId: '7d', displayName: '7d', window: 'weekly', remainingFraction: 0.91, resetTime: new Date(Date.now() + 86400_000).toISOString() }
            ]
          }
        ]
      }
    });
    qt.setCalibrationForTesting('app@example.com', {
      fiveHourCost: 35,
      sevenDayCost: 100,
      sampleCount5h: 2,
      sampleCountWeekly: 2,
      lastUpdated: Date.now()
    });
    qt.setCalibrationForTesting('inactive@example.com', {
      fiveHourCost: 20,
      sevenDayCost: 60,
      sampleCount5h: 1,
      sampleCountWeekly: 1,
      lastUpdated: Date.now(),
      history: [{ timestamp: Date.now(), dateKey: '2026-12-01', deltaCost: 1, deltaTokens: 100 }]
    });

    const mockEngine = {
      getGlobalOverview: () => ({
        accountDistribution: [
          {
            account: 'app@example.com',
            totalTokens: 1000,
            inputTok: 500,
            outTok: 500,
            cacheRead: 0,
            thinkTok: 0,
            requests: 1,
            conversationCount: 1,
            quotaCapacity: qt.getAccountQuotaCapacity('app@example.com', 1000, 1000, 1000, 1.5, 1.5, 1.5, true)
          }
        ]
      }),
      getQuotaTracker: () => qt
    } as any;

    const enriched = enrichAccountsWithQuota(
      {
        currentEmail: 'app@example.com',
        appCurrentEmail: 'app@example.com',
        cliCurrentEmail: null,
        runtimeSource: 'app',
        accounts: [
          { email: 'app@example.com', savedAt: 1, lastUsedAt: 2, isCurrent: true },
          { email: 'inactive@example.com', savedAt: 2, lastUsedAt: 1, isCurrent: false }
        ]
      },
      mockEngine
    );

    const appItem = enriched.accounts[0];
    expect(appItem.quota?.fiveHourFraction).toBe(0.72);
    expect(appItem.quota?.weeklyFraction).toBe(0.91);
    expect(appItem.quota?.fiveHourCost).toBe(35);
    expect((appItem.quota as any).history).toBeUndefined();

    const inactiveItem = enriched.accounts[1];
    expect(inactiveItem.quota?.fiveHourCost).toBe(20);
    expect(inactiveItem.quota?.sevenDayCost).toBe(60);
    expect(inactiveItem.quota?.fiveHourFraction).toBeUndefined();
    expect((inactiveItem.quota as any).history).toBeUndefined();
  });

  test('non-macOS platforms expose read-only App & CLI accounts and block switching/saving/deleting', () => {
    const fakeCliLogPath = path.join(tempDir, 'cli.log');
    fs.writeFileSync(
      fakeAppStoragePath,
      JSON.stringify({ 'agy.onboarding.lastLoginUsername': 'win-app@example.com' })
    );
    fs.writeFileSync(
      fakeCliLogPath,
      'I1126 13:12:02.098428 268 server_oauth.go:226] OAuth: authenticated successfully as win-cli@example.com\n'
    );

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      cliLogPath: fakeCliLogPath,
      platform: 'win32'
    });

    expect(vault.isSwitchingSupported()).toBe(false);

    const list = vault.listAccounts();
    expect(list.switchingSupported).toBe(false);
    expect(list.currentEmail).toBe('win-app@example.com');
    expect(list.appCurrentEmail).toBe('win-app@example.com');
    expect(list.cliCurrentEmail).toBe('win-cli@example.com');
    expect(list.accounts.map((a) => a.email)).toEqual([
      'win-app@example.com',
      'win-cli@example.com'
    ]);
    expect(list.accounts.every((a) => a.hasCredential === false)).toBe(true);

    expect(() => vault.saveCurrentAccount('app')).toThrow(/only supported on macOS/);
    expect(() => vault.switchAccount('win-cli@example.com', 'app')).toThrow(/only supported on macOS/);
    expect(() => vault.deleteAccount('win-cli@example.com')).toThrow(/only supported on macOS/);
    expect(vault.syncProfile({ email: 'win-app@example.com', displayName: 'Win User' })).toBe(false);
  });

  test('non-macOS deduplicates shared App and CLI active email in read-only list', () => {
    const fakeCliLogPath = path.join(tempDir, 'cli.log');
    fs.writeFileSync(
      fakeAppStoragePath,
      JSON.stringify({ 'agy.onboarding.lastLoginUsername': 'shared@example.com' })
    );
    fs.writeFileSync(
      fakeCliLogPath,
      'I1126 13:12:02.098428 268 server_oauth.go:226] OAuth: authenticated successfully as shared@example.com\n'
    );

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      cliLogPath: fakeCliLogPath,
      platform: 'linux'
    });

    const list = vault.listAccounts();
    expect(list.switchingSupported).toBe(false);
    expect(list.accounts.length).toBe(1);
    expect(list.accounts[0].email).toBe('shared@example.com');
    expect(list.accounts[0].activeClients).toEqual(['app', 'cli']);
    expect(list.accounts[0].hasCredential).toBe(false);
  });

  test('enrichAccountsWithQuota refreshes stale cached overview when live QuotaTracker fractions changed', () => {
    const qt = new QuotaTracker({ storageDir: tempDir, disableLocalLsFetch: true });
    qt.setLatestUserStatusForTesting({ userStatus: { email: 'live@example.com' } });
    qt.setLatestQuotaSummaryForTesting({
      response: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              {
                bucketId: '5h',
                displayName: '5h',
                window: '5h',
                remainingFraction: 0.42,
                resetTime: new Date(Date.now() + 3600_000).toISOString()
              }
            ]
          }
        ]
      }
    });

    let calls = 0;
    const mockEngine = {
      getGlobalOverview: (force = false) => {
        calls++;
        const frac = force ? 0.42 : 0.88;
        return {
          accountDistribution: [
            {
              account: 'live@example.com',
              totalTokens: 1000,
              inputTok: 500,
              outTok: 500,
              cacheRead: 0,
              thinkTok: 0,
              requests: 1,
              conversationCount: 1,
              quotaCapacity: {
                status: 'calibrated',
                fiveHourCost: 30,
                fiveHourFraction: frac
              }
            }
          ]
        };
      },
      getQuotaTracker: () => qt
    } as any;

    const enriched = enrichAccountsWithQuota(
      {
        currentEmail: 'live@example.com',
        appCurrentEmail: 'live@example.com',
        cliCurrentEmail: null,
        runtimeSource: 'app',
        accounts: [{ email: 'live@example.com', savedAt: 1, lastUsedAt: 2, isCurrent: true }]
      },
      mockEngine
    );

    expect(calls).toBe(2);
    expect(enriched.accounts[0].quota?.fiveHourFraction).toBe(0.42);
  });

  test('loadCalibratedPlans and enrichAccountsWithQuota propagate userTierName', () => {
    fs.writeFileSync(
      path.join(tempDir, 'quota_calibration.json'),
      JSON.stringify({
        'trial@example.com': {
          planDetails: {
            planName: 'Pro',
            teamsTier: 'TEAMS_TIER_PRO',
            userTierId: 'g1-pro-tier',
            userTierName: 'Google AI Pro · Trial'
          }
        }
      })
    );

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      platform: 'linux'
    });
    const plans = vault.loadCalibratedPlans();
    expect(plans['trial@example.com']).toEqual({
      isPro: true,
      planName: 'Pro',
      userTierName: 'Google AI Pro · Trial'
    });

    const qt = new QuotaTracker({ storageDir: tempDir, disableLocalLsFetch: true });
    const mockEngine = {
      getGlobalOverview: () => ({ accountDistribution: [] }),
      getQuotaTracker: () => qt
    } as any;

    const enriched = enrichAccountsWithQuota(
      {
        currentEmail: 'trial@example.com',
        appCurrentEmail: 'trial@example.com',
        cliCurrentEmail: null,
        runtimeSource: 'app',
        accounts: [{ email: 'trial@example.com', savedAt: 1, lastUsedAt: 2, isCurrent: true }]
      },
      mockEngine
    );
    expect(enriched.accounts[0].isPro).toBe(true);
    expect(enriched.accounts[0].planName).toBe('Pro');
    expect(enriched.accounts[0].userTierName).toBe('Google AI Pro · Trial');
    expect(enriched.accounts[0].quota?.userTierName).toBe('Google AI Pro · Trial');
  });

  test('supports slotted antigravity-unified slot and antigravity-unified-session flag switching', () => {
    const makePayload = (email: string, tok: string, unified?: boolean) =>
      'go-keyring-base64:' +
      Buffer.from(
        JSON.stringify({
          id_token_email: email,
          token: tok,
          ...(unified ? { unified: true } : {})
        })
      ).toString('base64');

    const unifiedActivePayload = makePayload('unified@example.com', 'tok_unified_fresh', true);
    const legacySavedPayload = makePayload('legacy@example.com', 'tok_legacy', false);
    const flagPath = path.join(tempDir, 'antigravity-unified-session');
    fs.writeFileSync(flagPath, '');
    fs.writeFileSync(
      fakeAppStoragePath,
      JSON.stringify({ 'agy.onboarding.lastLoginUsername': 'unified@example.com' })
    );

    const fakeKeychainStorage: Record<string, string> = {
      'gemini:antigravity-unified': unifiedActivePayload,
      'gemini:antigravity': legacySavedPayload
    };

    const mockExec = (args: string[]) => {
      if (args[0] === 'find-generic-password') {
        const val = fakeKeychainStorage[`${args[2]}:${args[4]}`];
        if (!val) throw new Error('Not found');
        return val;
      }
      if (args[0] === 'add-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        const wIdx = args.indexOf('-w');
        fakeKeychainStorage[`${args[sIdx + 1]}:${args[aIdx + 1]}`] = args[wIdx + 1];
        return '';
      }
      if (args[0] === 'delete-generic-password') {
        const sIdx = args.indexOf('-s');
        const aIdx = args.indexOf('-a');
        delete fakeKeychainStorage[`${args[sIdx + 1]}:${args[aIdx + 1]}`];
        return '';
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    };

    const vault = new AccountVault({
      storageDir: tempDir,
      appStoragePath: fakeAppStoragePath,
      unifiedSessionFlagPath: flagPath,
      execKeychainCmd: mockExec
    });

    // Seed legacy account in vault while active session is unified in Keychain
    fs.writeFileSync(
      vault.getVaultPath(),
      JSON.stringify({
        version: 1,
        accounts: {
          'legacy@example.com': {
            email: 'legacy@example.com',
            savedAt: 100,
            lastUsedAt: 100,
            keychainPayload: legacySavedPayload
          }
        }
      })
    );

    const listed1 = vault.listAccounts();
    expect(listed1.appCurrentEmail).toBe('unified@example.com');
    expect(listed1.currentEmail).toBe('unified@example.com');

    // Switch from unified account -> legacy account: clears flag and unified slot
    const switchToLegacy = vault.switchAccount('legacy@example.com', 'app');
    expect(switchToLegacy.success).toBe(true);
    expect(fs.existsSync(flagPath)).toBe(false);
    expect(fakeKeychainStorage['gemini:antigravity']).toBe(legacySavedPayload);
    expect(fakeKeychainStorage['gemini:antigravity-unified']).toBeUndefined();
    expect(
      JSON.parse(fs.readFileSync(fakeAppStoragePath, 'utf8'))['agy.onboarding.lastLoginUsername']
    ).toBe('legacy@example.com');

    // Switch back to unified account: restores flag, writes unified slot, clears legacy slot
    const switchToUnified = vault.switchAccount('unified@example.com', 'app');
    expect(switchToUnified.success).toBe(true);
    expect(fs.existsSync(flagPath)).toBe(true);
    expect(fakeKeychainStorage['gemini:antigravity-unified']).toBe(unifiedActivePayload);
    expect(fakeKeychainStorage['gemini:antigravity']).toBeUndefined();

    const listed2 = vault.listAccounts();
    expect(listed2.appCurrentEmail).toBe('unified@example.com');
    expect(listed2.accounts.find((a) => a.email === 'unified@example.com')?.isCurrent).toBe(true);
  });
});
