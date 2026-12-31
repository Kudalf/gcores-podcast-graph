export interface CoreMeta {
  generated_at_utc: string;
  source_last_sync: string | null;
  min_date: string;
  max_date: string;
  in_domain_total: number;
  in_domain_with_dj: number;
  multi_dj_episodes: number;
  gpass_episodes: number;
  excluded_category_episodes: number;
  excluded_entities: { id: string; name: string; hits: number }[];
  people_count: number;
  episodes_count: number;
}

export interface CategoryInfo {
  id: string;
  name: string;
  count: number;
}

export interface PersonInfo {
  id: string;
  name: string;
  avatar: string;
  n: number;
  first: string;
  last: string;
}

/**
 * Compact episode tuple:
 * [episodeId, dateYyyymmdd, catIdx, isGpass(0|1), durationSec, personIndices[]]
 */
export type CompactEpisode = [number, number, number, number, number, number[]];

export interface CoreIndex {
  meta: CoreMeta;
  categories: CategoryInfo[];
  people: PersonInfo[];
  episodes: CompactEpisode[];
}

/** Map of episodeId string -> [title, albumTitle] */
export type EpisodeMetaMap = Record<string, [string, string]>;

export type MetricType = 'newman' | 'raw' | 'jaccard' | 'cosine';

export interface FilterState {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  includeGpass: boolean;
  categoryIdx: number; // -1 for all
  metric: MetricType;
  minEpisodes: number;
  minCoAppearances: number;
  maxParticipants: number; // 0 for unlimited
  useTimeDecay: boolean;
  focusPersonIdx: number | null;
}

export interface ComputedNode {
  idx: number;
  id: string;
  name: string;
  avatar: string;
  episodes: number;
  degree: number;
  weightedStrength: number;
  community: number;
  firstDate: string;
  lastDate: string;
}

export interface ComputedEdge {
  sourceIdx: number;
  targetIdx: number;
  raw: number;
  newman: number;
  jaccard: number;
  cosine: number;
  weight: number; // active metric value (with optional time decay)
}

export interface GraphSnapshot {
  nodes: ComputedNode[];
  edges: ComputedEdge[];
  nodeMap: Map<number, ComputedNode>;
  episodeCountInWindow: number;
  multiEpisodeCountInWindow: number;
  gpassEpisodeCountInWindow: number;
  totalActivePeople: number;
  communities: { id: number; label: string; color: string; size: number; topMembers: string[] }[];
  filteredEpisodes: CompactEpisode[];
}

export interface PairSelection {
  aIdx: number;
  bIdx: number;
}
