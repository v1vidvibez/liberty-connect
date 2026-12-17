import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  InMemoryStateStore,
  ProtocolError,
  RtdbPaths,
  can,
  canTransitionCallState,
  mapErlcTeamToRole,
  resolveEffectiveRole,
  type ActorContext,
} from '@liberty-connect/protocol';

describe('Team Role Mapping & RBAC Matrix', () => {
  it('maps Police and Sheriff teams to police, Fire/EMS to fire_ems, and others to civilian', () => {
    expect(mapErlcTeamToRole('Police')).toBe('police');
    expect(mapErlcTeamToRole('Sheriff')).toBe('police');
    expect(mapErlcTeamToRole('Liberty County Sheriff')).toBe('police');
    expect(mapErlcTeamToRole('Fire')).toBe('fire_ems');
    expect(mapErlcTeamToRole('EMS')).toBe('fire_ems');
    expect(mapErlcTeamToRole('Fire/EMS')).toBe('fire_ems');
    expect(mapErlcTeamToRole('Civilian')).toBe('civilian');
    expect(mapErlcTeamToRole('DOT')).toBe('civilian');
    expect(mapErlcTeamToRole(null)).toBe('civilian');
  });

  it('prevents remote role overrides from escalating to owner_host', () => {
    expect(resolveEffectiveRole('Civilian', 'police')).toBe('police');
    expect(resolveEffectiveRole('Police', null)).toBe('police');
    expect(() =>
      resolveEffectiveRole('Civilian', 'owner_host' as unknown as 'police'),
    ).toThrow();
  });

  it('enforces fail-closed RBAC across owner_host, police, fire_ems, and civilian', () => {
    // Civilian denials
    expect(can('civilian', 'phone.core')).toBe(true);
    expect(can('civilian', 'emergency911.create')).toBe(true);
    expect(can('civilian', 'emergency911.viewOwn', { isIncidentReporter: true })).toBe(true);
    expect(can('civilian', 'emergency911.viewOwn', { isIncidentReporter: false })).toBe(false);
    expect(can('civilian', 'mdt.access')).toBe(false);
    expect(can('civilian', 'mdt.cad.manage')).toBe(false);
    expect(can('civilian', 'mdt.records.read')).toBe(false);
    expect(can('civilian', 'mdt.records.write')).toBe(false);
    expect(can('civilian', 'fireEms.dispatch.access')).toBe(false);
    expect(can('civilian', 'emergency911.viewPolice')).toBe(false);
    expect(can('civilian', 'emergency911.viewFireEms')).toBe(false);
    expect(can('civilian', 'host.manager')).toBe(false);

    // Fire/EMS denials & permissions
    expect(can('fire_ems', 'fireEms.dispatch.access')).toBe(true);
    expect(can('fire_ems', 'emergency911.viewFireEms')).toBe(true);
    expect(can('fire_ems', 'emergency911.respondFireEms')).toBe(true);
    expect(can('fire_ems', 'mdt.access')).toBe(false);
    expect(can('fire_ems', 'mdt.records.read')).toBe(false);
    expect(can('fire_ems', 'emergency911.viewPolice')).toBe(false);

    // Police/Sheriff permissions
    expect(can('police', 'mdt.access')).toBe(true);
    expect(can('police', 'mdt.cad.manage')).toBe(true);
    expect(can('police', 'mdt.records.read')).toBe(true);
    expect(can('police', 'mdt.records.write')).toBe(true);
    expect(can('police', 'emergency911.viewPolice')).toBe(true);
    expect(can('police', 'emergency911.viewFireEms', { policeCanReadFireEms: false })).toBe(false);
    expect(can('police', 'emergency911.viewFireEms', { policeCanReadFireEms: true })).toBe(true);
    expect(can('police', 'host.manager')).toBe(false);

    // Host-local-only owner actions
    expect(can('owner_host', 'host.manager', { isHostLocal: false })).toBe(false);
    expect(can('owner_host', 'host.manager', { isHostLocal: true })).toBe(true);
    expect(can('owner_host', 'wallet.grant', { isHostLocal: true })).toBe(true);
  });

  it('validates call signaling state machine transitions', () => {
    expect(canTransitionCallState('idle', 'ringing')).toBe(true);
    expect(canTransitionCallState('ringing', 'accepted')).toBe(true);
    expect(canTransitionCallState('ringing', 'declined')).toBe(true);
    expect(canTransitionCallState('accepted', 'ended')).toBe(true);
    expect(canTransitionCallState('idle', 'accepted')).toBe(false);
    expect(canTransitionCallState('ended', 'accepted')).toBe(false);
  });
});

describe('Firebase RTDB Rules & InMemoryStateStore Isolation', () => {
  it('parses database.rules.json and verifies fail-closed root and role-scoped rules', () => {
    const rulesPath = path.resolve(process.cwd(), 'database.rules.json');
    const raw = JSON.parse(fs.readFileSync(rulesPath, 'utf8')) as {
      rules: {
        '.read': boolean;
        '.write': boolean;
        servers?: {
          $serverId?: Record<string, Record<string, unknown>>;
        };
      };
    };
    expect(raw.rules['.read']).toBe(false);
    expect(raw.rules['.write']).toBe(false);
    const serverScope = raw.rules.servers?.$serverId;
    expect(serverScope?.police?.['.read']).toContain("role').val() == 'police'");
    expect(serverScope?.fire_ems?.['.read']).toContain("role').val() == 'fire_ems'");
    expect(serverScope?.invites).toBeDefined();
    expect(serverScope?.mediaRelay).toBeDefined();
  });

  it('blocks civilians from reading/writing police, fire_ems, invites, and other user paths in StateStore', async () => {
    const store = new InMemoryStateStore();
    const host: ActorContext = { uid: 'host-1', role: 'owner_host', isHost: true };
    const police: ActorContext = { uid: 'leo-1', role: 'police', isHost: false };
    const fire: ActorContext = { uid: 'ems-1', role: 'fire_ems', isHost: false };
    const civ: ActorContext = { uid: 'civ-1', role: 'civilian', isHost: false };

    await store.set(host, RtdbPaths.policeRecord('rec-1'), { title: 'BOLO' });
    await store.set(host, RtdbPaths.fireEmsIncident('inc-1'), { category: 'Medical' });
    await store.set(host, RtdbPaths.invite('hash-1'), { username: 'Player1' });
    await store.set(host, RtdbPaths.userWallet('leo-1'), { balance: 100 });

    // Police can read police records; civilian and fire_ems cannot
    expect(await store.get(police, RtdbPaths.policeRecord('rec-1'))).toEqual({ title: 'BOLO' });
    await expect(store.get(civ, RtdbPaths.policeRecord('rec-1'))).rejects.toThrow(ProtocolError);
    await expect(store.get(fire, RtdbPaths.policeRecord('rec-1'))).rejects.toThrow(ProtocolError);

    // Fire/EMS can read fire_ems; civilian cannot
    expect(await store.get(fire, RtdbPaths.fireEmsIncident('inc-1'))).toEqual({ category: 'Medical' });
    await expect(store.get(civ, RtdbPaths.fireEmsIncident('inc-1'))).rejects.toThrow(ProtocolError);

    // Invites and other user wallets are strictly protected
    await expect(store.get(police, RtdbPaths.invite('hash-1'))).rejects.toThrow(ProtocolError);
    await expect(store.get(civ, RtdbPaths.userWallet('leo-1'))).rejects.toThrow(ProtocolError);
    await expect(store.set(police, RtdbPaths.userWallet('leo-1'), { balance: 99999 })).rejects.toThrow(
      ProtocolError,
    );
  });
});
