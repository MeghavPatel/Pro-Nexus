export type NavigationTab = 'chat' | 'projects' | 'discovery' | 'research' | 'actions' | 'memory' | 'settings';

export interface Project {
  id: string;
  name: string;
  description: string;
  status: 'planning' | 'active' | 'paused' | 'completed';
  spec?: ProjectSpecification;
  created_at?: string;
  updated_at?: string;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface Level2Suggestion {
  action: 'open_app' | 'open_folder';
  target: string;
  display: string;
}

export interface Level2RouteResponse {
  handled: boolean;
  executed?: boolean;
  mode:
    | 'chat'
    | 'executed'
    | 'plan_pending'
    | 'needs_confirmation'
    | 'unsupported_app'
    | 'blocked_level3'
    | 'rejected'
    | 'failed'
    | 'denied';
  action?: string;
  target?: string;
  reply?: string;
  plan_id?: string;
  steps?: Level2PlanStep[];
  suggestion?: Level2Suggestion;
  log?: Level2ActionLog | null;
  logs?: Level2ActionLog[];
}

export interface DiscoveryQuestion {
  id: string;
  text: string;
  type: 'choice' | 'multiselect' | 'text' | 'skip';
  options?: string[];
  allow_custom?: boolean;
  allow_not_sure?: boolean;
  category: string;
}

export interface DiscoverySession {
  session_id: string;
  title: string;
  initial_prompt: string;
  flow_type: string;
  total_questions_estimated: number;
  current_question?: DiscoveryQuestion;
  status: 'in_progress' | 'completed';
}

export interface ConfirmedDecision {
  question: string;
  decision: any;
  type: string;
}

export interface ProjectSpecification {
  title: string;
  initial_goal: string;
  confirmed_decisions: ConfirmedDecision[];
  assumptions: ConfirmedDecision[];
  recommended_architecture: {
    frontend: string;
    backend: string;
    database: string;
    state_management: string;
  };
  status: 'pending_user_approval' | 'approved';
  next_steps: string[];
}

export interface MemoryItem {
  id: string;
  category:
    | 'personal_preference'
    | 'project_decision'
    | 'conversation_context'
    | 'confirmed_decision'
    | 'technical_doc'
    | 'task_history';
  project_id?: string;
  key: string;
  content: string;
  source: string;
  confidence: number;
  is_active: number;
  created_at?: string;
  updated_at?: string;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface Level2Suggestion {
  action: 'open_app' | 'open_folder';
  target: string;
  display: string;
}

export interface Level2RouteResponse {
  handled: boolean;
  executed?: boolean;
  mode:
    | 'chat'
    | 'executed'
    | 'plan_pending'
    | 'needs_confirmation'
    | 'unsupported_app'
    | 'blocked_level3'
    | 'rejected'
    | 'failed'
    | 'denied';
  action?: string;
  target?: string;
  reply?: string;
  plan_id?: string;
  steps?: Level2PlanStep[];
  suggestion?: Level2Suggestion;
  log?: Level2ActionLog | null;
  logs?: Level2ActionLog[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  project_id?: string | null;
  model_name?: string | null;
  archived: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

export interface ConversationMessage {
  id: number | string;
  conversation_id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model_name?: string | null;
  provider?: string | null;
  tokens_per_second?: number | null;
  eval_count?: number | null;
  created_at?: string;
  isMock?: boolean;
  wasCancelled?: boolean;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}

export interface ConversationSearchHit {
  conversation_id: string;
  title: string;
  model_name?: string | null;
  updated_at: string;
  snippet: string;
  match_source: 'fts5' | 'title';
}

export interface BackgroundTaskState {
  active: boolean;
  title?: string;
  detail?: string;
  progress?: number;
  status?: 'idle' | 'running' | 'done' | 'error';
}

export interface NoteItem {
  id: string;
  kind: 'note' | 'todo' | 'reminder';
  title: string;
  content: string;
  is_done: number;
  remind_at?: string | null;
  notified_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface Level2Suggestion {
  action: 'open_app' | 'open_folder';
  target: string;
  display: string;
}

export interface Level2RouteResponse {
  handled: boolean;
  executed?: boolean;
  mode:
    | 'chat'
    | 'executed'
    | 'plan_pending'
    | 'needs_confirmation'
    | 'unsupported_app'
    | 'blocked_level3'
    | 'rejected'
    | 'failed'
    | 'denied';
  action?: string;
  target?: string;
  reply?: string;
  plan_id?: string;
  steps?: Level2PlanStep[];
  suggestion?: Level2Suggestion;
  log?: Level2ActionLog | null;
  logs?: Level2ActionLog[];
}

export interface WorkspaceFileEntry {
  path: string;
  size_bytes: number;
}

export interface WorkspaceTreeResponse {
  root_path: string;
  folder_name: string;
  file_count: number;
  truncated: boolean;
  files: WorkspaceFileEntry[];
}

export interface WorkspaceFileReadResponse {
  relative_path: string;
  size_bytes: number;
  truncated: boolean;
  content: string;
}

export interface ResearchSource {
  url: string;
  domain: string;
  title: string;
  fetched_at: string;
  bytes_read: number;
}

export interface ResearchRequestItem {
  id: string;
  topic: string;
  target_url: string;
  target_domain: string;
  mode: 'legal_research' | 'tech_research';
  permission_status: 'pending' | 'approved' | 'denied' | 'completed' | 'failed';
  approved_at?: string | null;
  summary?: string | null;
  sources: ResearchSource[];
  disclaimer: string;
  created_at?: string;
  updated_at?: string;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface Level2Suggestion {
  action: 'open_app' | 'open_folder';
  target: string;
  display: string;
}

export interface Level2RouteResponse {
  handled: boolean;
  executed?: boolean;
  mode:
    | 'chat'
    | 'executed'
    | 'plan_pending'
    | 'needs_confirmation'
    | 'unsupported_app'
    | 'blocked_level3'
    | 'rejected'
    | 'failed'
    | 'denied';
  action?: string;
  target?: string;
  reply?: string;
  plan_id?: string;
  steps?: Level2PlanStep[];
  suggestion?: Level2Suggestion;
  log?: Level2ActionLog | null;
  logs?: Level2ActionLog[];
}

export interface ResourceMetrics {
  cpu_percent: number;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_available_gb: number;
  ram_load_percent: number;
  status: 'normal' | 'constrained' | 'critical';
  active_tasks_count: number;
  can_start_heavy_task: boolean;
  timestamp: number;
}

export interface ResourceLimits {
  max_cpu_percent: number;
  min_ram_gb: number;
  max_concurrent_tasks: number;
  active_workers: string[];
}

export type CompanionEyeState = 'idle' | 'blink' | 'look_left' | 'look_right' | 'listening' | 'processing' | 'happy';

export interface AIModelCatalogItem {
  name: string;
  display_name: string;
  role: string;
  role_label: string;
  is_chat_allowed: boolean;
  requires_confirmation: boolean;
  min_ram_gb: number;
  is_experimental: boolean;
  warning_message?: string | null;
  is_installed: boolean;
  size_gb?: number | null;
  parameter_size?: string;
  is_resident: boolean;
  is_loaded: boolean;
  ownership?: 'nexus_managed' | 'external_unowned' | null;
  is_selected: boolean;
  provider: string;
  is_mock: boolean;
}

export interface AIModelCatalogResponse {
  ollama_available: boolean;
  embedded_available?: boolean;
  selected_model: string;
  nexus_managed_model: string | null;
  is_generating: boolean;
  active_generation_model: string | null;
  models: AIModelCatalogItem[];
}

export interface AIProviderStatus {
  active_provider_id: 'ollama' | 'embedded' | 'mock';
  active_display_name: string;
  mode: 'auto' | 'embedded' | 'ollama' | 'mock';
  ollama_available: boolean;
  embedded_available?: boolean;
  embedded_endpoint?: string;
  is_mock_fallback: boolean;
  is_generating: boolean;
  active_generation_model?: string | null;
  fallback_notice?: string | null;
}

export interface NexusBridge {
  system: {
    getSessionToken?: () => Promise<string | null>;
    getHealth: () => Promise<any>;
    getMetrics: () => Promise<any>;
    exitApp: () => void;
    minimizeApp: () => void;
    toggleCompanion: () => void;
    enterMiniMode?: () => void;
    enterMainMode?: () => void;
    readClipboardText?: () => Promise<string>;
    pickFileAndRead?: () => Promise<{ name?: string; path?: string; content?: string; truncated?: boolean; error?: string } | null>;
    pickFolder?: () => Promise<string | null>;
  };
  companion: {
    onStateChange: (callback: (state: any) => void) => () => void;
    sendAction: (action: string, payload?: any) => void;
    setExpanded?: (expanded: boolean) => void;
    close?: () => void;
    reportBackgroundTask?: (task: BackgroundTaskState) => void;
  };
}

declare global {
  interface Window {
    nexusAPI?: NexusBridge;
  }
}
