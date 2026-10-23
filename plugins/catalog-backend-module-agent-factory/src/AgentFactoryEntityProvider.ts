import { LoggerService } from '@backstage/backend-plugin-api';
import { Entity } from '@backstage/catalog-model';
import { EntityProvider, EntityProviderConnection } from '@backstage/plugin-catalog-node';

/** Annotations put on every entity this provider emits. */
export const AF_AGENT_ID_ANNOTATION = 'agent-factory/agent-id';
export const AF_SKILL_ID_ANNOTATION = 'agent-factory/skill-id';

const OWNER = 'group:default/platform-team';
const SYSTEM = 'system:default/agent-factory';

/** Catalog names allow [a-zA-Z0-9-_.], up to 63 characters. */
function safeName(prefix: string, id: string) {
  return `${prefix}${id}`.replace(/[^a-zA-Z0-9\-_.]/g, '-').slice(0, 63).replace(/[-_.]+$/, '');
}

/** Catalog tags allow [a-z0-9:+#] separated by '-', up to 63 characters. */
function safeTags(tags: string[] = []) {
  const out = new Set<string>();
  for (const t of tags) {
    const tag = t.toLowerCase().replace(/[^a-z0-9:+#]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
    if (tag) out.add(tag);
  }
  return [...out].slice(0, 10);
}

export const agentEntityName = (agentId: string) => safeName('af-', agentId);
export const skillEntityName = (skillId: string) => safeName('af-skill-', skillId);

/**
 * Mirrors Agent Factory's registry into the catalog: every agent becomes a
 * Component of type `ai-agent`, every skill a Resource of type `agent-skill`,
 * and each agent depends on the skills it uses. Agents the Super Agent creates
 * appear on the next refresh; deleted ones disappear.
 */
export class AgentFactoryEntityProvider implements EntityProvider {
  private connection?: EntityProviderConnection;

  constructor(
    private readonly baseUrl: string,
    private readonly uiUrl: string,
    private readonly logger: LoggerService,
  ) {}

  getProviderName() {
    return 'agent-factory';
  }

  async connect(connection: EntityProviderConnection) {
    this.connection = connection;
  }

  async refresh() {
    if (!this.connection) return;
    let agents: any[];
    let skills: any[];
    try {
      [agents, skills] = await Promise.all([this.get('/api/agents'), this.get('/api/skills')]);
    } catch (e) {
      // Keep what the catalog already has rather than wiping it while Agent Factory is down.
      this.logger.warn(`Agent Factory not reachable at ${this.baseUrl}; catalog left unchanged (${(e as Error).message})`);
      return;
    }
    const location = `url:${this.baseUrl}/api/agents`;
    const annotations = {
      'backstage.io/managed-by-location': location,
      'backstage.io/managed-by-origin-location': location,
    };

    const skillEntities: Entity[] = skills.map(s => ({
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Resource',
      metadata: {
        name: skillEntityName(s.id),
        title: `Skill · ${s.name}`,
        description: s.description || undefined,
        tags: safeTags(s.tags),
        annotations: {
          ...annotations,
          [AF_SKILL_ID_ANNOTATION]: s.id,
          'agent-factory/skill-version': String(s.version),
          ...(s.tool_impl ? { 'agent-factory/tool': s.tool_impl } : {}),
        },
        links: [{ url: `${this.uiUrl}/skills/${s.id}`, title: 'Open in Agent Factory' }],
      },
      spec: { type: 'agent-skill', owner: OWNER, system: SYSTEM },
    }));
    const knownSkills = new Set(skills.map(s => s.id));

    const agentEntities: Entity[] = agents.map(a => {
      const rate = a.success_rate === null || a.success_rate === undefined ? 'n/a' : `${Math.round(a.success_rate * 100)}%`;
      return {
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: {
          name: agentEntityName(a.id),
          title: a.name,
          description: `${a.role || 'AI agent'} · used ${a.usage_count}× · success ${rate} · ${
            a.created_by === 'super_agent' ? 'created by the Super Agent' : 'created by a person'
          }`,
          tags: safeTags([...(a.tags ?? []), a.created_by === 'super_agent' ? 'auto-created' : 'hand-made']),
          annotations: {
            ...annotations,
            [AF_AGENT_ID_ANNOTATION]: a.id,
            'agent-factory/created-by': a.created_by,
            'agent-factory/model': a.model ?? 'default',
            'agent-factory/version': String(a.version),
          },
          links: [{ url: `${this.uiUrl}/agents/${a.id}`, title: 'Open in Agent Factory' }],
        },
        spec: {
          type: 'ai-agent',
          lifecycle: 'experimental',
          owner: OWNER,
          system: SYSTEM,
          subcomponentOf: 'component:default/agent-factory',
          dependsOn: (a.skills ?? [])
            .filter((s: any) => knownSkills.has(s.skill_id))
            .map((s: any) => `resource:default/${skillEntityName(s.skill_id)}`),
        },
      };
    });

    await this.connection.applyMutation({
      type: 'full',
      entities: [...skillEntities, ...agentEntities].map(entity => ({ entity, locationKey: 'agent-factory' })),
    });
    this.logger.info(`Agent Factory: catalog now has ${agents.length} agents and ${skills.length} skills`);
  }

  private async get(path: string) {
    const res = await fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`${path} returned ${res.status}`);
    return res.json();
  }
}
