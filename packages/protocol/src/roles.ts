import { z } from 'zod';

export const RoleSchema = z.enum(['owner_host', 'police', 'fire_ems', 'civilian']);
export type Role = z.infer<typeof RoleSchema>;

export const ClientAssignableRoleSchema = z.enum(['police', 'fire_ems', 'civilian']);
export type ClientAssignableRole = z.infer<typeof ClientAssignableRoleSchema>;

export const AgencyTypeSchema = z.enum(['pd', 'sheriff', 'fire', 'ems', 'civilian']);
export type AgencyType = z.infer<typeof AgencyTypeSchema>;

/**
 * Maps a specific department/agency to its underlying RBAC client role.
 */
export function agencyToRole(agency: AgencyType): ClientAssignableRole {
  switch (agency) {
    case 'pd':
    case 'sheriff':
      return 'police';
    case 'fire':
    case 'ems':
      return 'fire_ems';
    case 'civilian':
      return 'civilian';
  }
}

/**
 * Infers the specific agency/department from an ER:LC team name, callsign, or username,
 * falling back to the provided client role when no explicit keyword matches.
 */
export function inferAgencyFromTeamOrName(
  teamOrName: string,
  role?: ClientAssignableRole,
): AgencyType {
  const normalized = teamOrName.trim().toLowerCase();
  if (normalized) {
    if (
      normalized.includes('sheriff') ||
      normalized.includes('deputy') ||
      /(?:^|[^a-z])(?:lcso|rcso)(?:$|[^a-z])/.test(normalized)
    ) {
      return 'sheriff';
    }
    if (
      normalized.includes('paramedic') ||
      normalized.includes('medic') ||
      /(?:^|[^a-z])(?:ems|lcems)(?:$|[^a-z])/.test(normalized)
    ) {
      return 'ems';
    }
    if (
      normalized.includes('fire') ||
      normalized.includes('engine') ||
      /(?:^|[^a-z])(?:fd|lcfd|rcfr)(?:$|[^a-z])/.test(normalized)
    ) {
      return 'fire';
    }
    if (
      normalized.includes('police') ||
      normalized.includes('officer') ||
      /(?:^|[^a-z])(?:pd|lcpd)(?:$|[^a-z])/.test(normalized)
    ) {
      return 'pd';
    }
  }

  if (role === 'police') return 'pd';
  if (role === 'fire_ems') return 'fire';
  return 'civilian';
}

export type Action =
  | 'phone.core'
  | 'messages.send'
  | 'calls.signal'
  | 'emergency911.create'
  | 'emergency911.viewOwn'
  | 'emergency911.viewPolice'
  | 'emergency911.viewFireEms'
  | 'emergency911.respondPolice'
  | 'emergency911.respondFireEms'
  | 'mdt.access'
  | 'mdt.cad.manage'
  | 'mdt.records.read'
  | 'mdt.records.write'
  | 'mdt.records.delete'
  | 'mdt.command.execute'
  | 'fireEms.dispatch.access'
  | 'wallet.grant'
  | 'wallet.transfer'
  | 'host.manager'
  | 'host.invites.manage'
  | 'host.calibration.manage'
  | 'host.customApps.approve';

export interface RbacContext {
  isIncidentReporter?: boolean;
  policeCanReadFireEms?: boolean;
  isHostLocal?: boolean;
}

const POLICE_TEAM_ALIASES = new Set([
  'police',
  'sheriff',
  'rcso',
  'lcso',
  'law enforcement',
  'leo',
  'state police',
  'trooper',
  'deputy',
]);

const FIRE_EMS_TEAM_ALIASES = new Set([
  'fire',
  'ems',
  'fire/ems',
  'fire department',
  'paramedic',
  'firefighter',
  'lcfd',
  'rcfr',
]);

/**
 * Maps an official ER:LC team string to a Liberty Connect client role.
 * Police explicitly includes Sheriff.
 */
export function mapErlcTeamToRole(team: string | null | undefined): ClientAssignableRole {
  if (!team) {
    return 'civilian';
  }
  const normalized = team.trim().toLowerCase();
  if (POLICE_TEAM_ALIASES.has(normalized) || normalized.includes('police') || normalized.includes('sheriff')) {
    return 'police';
  }
  if (
    FIRE_EMS_TEAM_ALIASES.has(normalized) ||
    normalized.includes('fire') ||
    normalized.includes('ems') ||
    normalized.includes('paramedic')
  ) {
    return 'fire_ems';
  }
  return 'civilian';
}

/**
 * Resolves the effective client role from live ER:LC team state and an optional Host override.
 * Overrides can never escalate a remote device to 'owner_host'.
 */
export function resolveEffectiveRole(
  liveTeam: string | null | undefined,
  overrideRole?: ClientAssignableRole | null,
): ClientAssignableRole {
  if (overrideRole !== undefined && overrideRole !== null) {
    return ClientAssignableRoleSchema.parse(overrideRole);
  }
  return mapErlcTeamToRole(liveTeam);
}

/**
 * Host-enforced fail-closed RBAC decision function.
 */
export function can(role: Role, action: Action, ctx: RbacContext = {}): boolean {
  if (
    action === 'host.manager' ||
    action === 'host.invites.manage' ||
    action === 'host.calibration.manage' ||
    action === 'host.customApps.approve' ||
    action === 'wallet.grant'
  ) {
    return role === 'owner_host' && ctx.isHostLocal === true;
  }

  if (role === 'owner_host') {
    if (action === 'emergency911.viewOwn') {
      return true;
    }
    return ctx.isHostLocal === true;
  }

  switch (action) {
    case 'phone.core':
    case 'messages.send':
    case 'calls.signal':
    case 'emergency911.create':
    case 'wallet.transfer':
      return true;

    case 'emergency911.viewOwn':
      return ctx.isIncidentReporter === true;

    case 'emergency911.viewPolice':
    case 'emergency911.respondPolice':
    case 'mdt.access':
    case 'mdt.cad.manage':
    case 'mdt.records.read':
    case 'mdt.records.write':
    case 'mdt.records.delete':
    case 'mdt.command.execute':
      return role === 'police';

    case 'emergency911.viewFireEms':
      return role === 'fire_ems' || (role === 'police' && ctx.policeCanReadFireEms === true);

    case 'emergency911.respondFireEms':
    case 'fireEms.dispatch.access':
      return role === 'fire_ems';

    default: {
      const _exhaustive: never = action;
      void _exhaustive;
      return false;
    }
  }
}
