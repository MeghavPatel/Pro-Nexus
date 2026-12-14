export type NavigationTab = 'chat' | 'projects' | 'discovery' | 'research' | 'actions' | 'memory' | 'settings';
export type ApprovalScope = 'once' | 'session' | 'always';

export interface ModelBenchmarkEntry {
  model: string;
  display_name: string;
  status: 'ok' | 'skipped_admission' | 'skipped_invalid' | 'failed';
  tokens_per_second?: number;
  elapsed_ms?: number;
  eval_count?: number;
  provider?: string;
  is_mock?: boolean;
  ram_used_gb?: number | null;
  ram_available_gb?: number | null;
  size_gb?: number | null;
  capabilities?: string[];
  error?: string;
  benchmarked_at?: string;
}

export interface TaskAssignmentDefinition {
  task: string;
  label: string;
  criteria: string;
}

export interface TaskAssignmentsResponse {
  saved: {
    mode: 'auto' | 'manual';
    assignments: Record<string, string>;
    reasons: Record<string, string>;
    updated_at?: string | null;
  };
  recommended_auto: {
    mode: 'auto';
    assignments: Record<string, string>;
    reasons: Record<string, string>;
    hardware_tier?: string;
    hardware_tier_label?: string;
  };
  task_definitions: TaskAssignmentDefinition[];
  models?: AIModelCatalogItem[];
}

export interface Project {
  id: string;
  name: string;
  description: string;
  status: 'planning' | 'active' | 'paused' | 'completed';
  spec?: ProjectSpecification;
  created_at?: string;
  updated_at?: string;
}

export interface ProjectAdvisorQuestion {
  id: string;
  question: string;
  why_it_matters: string;
  suggested_answers: string[];
}

export interface ProjectAdvisorOption {
  id: string;
  name: string;
  tagline: string;
  stack: string[];
  best_for: string;
  effort: 'Low' | 'Medium' | 'High' | string;
  cost: string;
  pros: string[];
  cons: string[];
}

export interface ProjectAdvisorResponse {
  mode: string;
  model_used: string;
  idea: string;
  answers: Record<string, string>;
  project_summary: string;
  clarifying_questions: ProjectAdvisorQuestion[];
  options: ProjectAdvisorOption[];
  recommendation: {
    winner_option_id: string;
    winner_name: string;
    verdict: string;
    why_better: string;
    when_to_pick_alternatives: string;
  };
  step_by_step_plan: Array<{
    step: number;
    title: string;
    details: string;
  }>;
  follow_up_answer?: string | null;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'youtube_play' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface CustomAllowlistApp {
  id: string;
  app_key: string;
  display_name: string;
  executable_path: string;
  aliases: string[];
  added_by?: string;
  created_at?: string;
}

export interface FreeToolDefinition {
  id: string;
  name: string;
  requires_key: boolean;
  key_slot?: string;
  category: string;
}

export interface FreeApiKeySlotStatus {
  slot: string;
  label: string;
  hint: string;
  configured: boolean;
  masked?: string | null;
}

export interface FreeToolsCatalogResponse {
  tools: FreeToolDefinition[];
  key_slots: FreeApiKeySlotStatus[];
}

export interface SelfQueryResponse {
  handled: boolean;
  intent: string;
  stage?: string;
  reply?: string;
  data?: Record<string, any>;
}

export interface AIRouteDecision {
  selected_model: string;
  display_name: string;
  route_category: string;
  reason: string;
  admitted: boolean;
  admission_note?: string | null;
  fallback_triggered?: boolean;
  fallback_reason_type?: 'cpu' | 'ram' | 'both' | 'resource' | null;
  fallback_notification?: string | null;
  notifications_muted?: boolean;
  requires_confirmation: boolean;
  is_task_override?: boolean;
  capabilities?: string[];
  hardware_tier?: string;
  permissions_used: string[];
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
  matched_via?: string;
  score?: number;
  decision_reason?: string;
}

export interface MemorySearchResponse {
  results: MemoryItem[];
  retrieval_mode: string;
  semantic_active: boolean;
  decision_reason: string;
}

export interface MemoryCandidateSuggestion {
  category: MemoryItem['category'];
  key: string;
  content: string;
}

export interface WorkspaceIntelligenceResponse {
  root_path: string;
  folder_name: string;
  file_count: number;
  truncated: boolean;
  detected_stack: string[];
  extension_counts: Record<string, number>;
  readme_preview: string;
  query: string;
  matches: { path: string; line: number; snippet: string }[];
  read_only: boolean;
}

export interface Level2PlanStep {
  action: 'open_app' | 'open_folder' | 'open_url';
  target: string;
  display: string;
  editable_query?: string;
  search_engine?: 'google' | 'youtube' | 'youtube_play' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface CustomAllowlistApp {
  id: string;
  app_key: string;
  display_name: string;
  executable_path: string;
  aliases: string[];
  added_by?: string;
  created_at?: string;
}

export interface FreeToolDefinition {
  id: string;
  name: string;
  requires_key: boolean;
  key_slot?: string;
  category: string;
}

export interface FreeApiKeySlotStatus {
  slot: string;
  label: string;
  hint: string;
  configured: boolean;
  masked?: string | null;
}

export interface FreeToolsCatalogResponse {
  tools: FreeToolDefinition[];
  key_slots: FreeApiKeySlotStatus[];
}

export interface SelfQueryResponse {
  handled: boolean;
  intent: string;
  stage?: string;
  reply?: string;
  data?: Record<string, any>;
}

export interface AIRouteDecision {
  selected_model: string;
  display_name: string;
  route_category: string;
  reason: string;
  admitted: boolean;
  admission_note?: string | null;
  fallback_triggered?: boolean;
  fallback_reason_type?: 'cpu' | 'ram' | 'both' | 'resource' | null;
  fallback_notification?: string | null;
  notifications_muted?: boolean;
  requires_confirmation: boolean;
  is_task_override?: boolean;
  capabilities?: string[];
  hardware_tier?: string;
  permissions_used: string[];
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
  search_engine?: 'google' | 'youtube' | 'youtube_play' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface CustomAllowlistApp {
  id: string;
  app_key: string;
  display_name: string;
  executable_path: string;
  aliases: string[];
  added_by?: string;
  created_at?: string;
}

export interface FreeToolDefinition {
  id: string;
  name: string;
  requires_key: boolean;
  key_slot?: string;
  category: string;
}

export interface FreeApiKeySlotStatus {
  slot: string;
  label: string;
  hint: string;
  configured: boolean;
  masked?: string | null;
}

export interface FreeToolsCatalogResponse {
  tools: FreeToolDefinition[];
  key_slots: FreeApiKeySlotStatus[];
}

export interface SelfQueryResponse {
  handled: boolean;
  intent: string;
  stage?: string;
  reply?: string;
  data?: Record<string, any>;
}

export interface AIRouteDecision {
  selected_model: string;
  display_name: string;
  route_category: string;
  reason: string;
  admitted: boolean;
  admission_note?: string | null;
  fallback_triggered?: boolean;
  fallback_reason_type?: 'cpu' | 'ram' | 'both' | 'resource' | null;
  fallback_notification?: string | null;
  notifications_muted?: boolean;
  requires_confirmation: boolean;
  is_task_override?: boolean;
  capabilities?: string[];
  hardware_tier?: string;
  permissions_used: string[];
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
  search_engine?: 'google' | 'youtube' | 'youtube_play' | 'url';
}

export interface Level2ActionLog {
  id: number;
  action: 'open_app' | 'open_folder' | 'open_url' | 'rejected';
  target: string;
  result: string;
  created_at: string;
}

export interface CustomAllowlistApp {
  id: string;
  app_key: string;
  display_name: string;
  executable_path: string;
  aliases: string[];
  added_by?: string;
  created_at?: string;
}

export interface FreeToolDefinition {
  id: string;
  name: string;
  requires_key: boolean;
  key_slot?: string;
  category: string;
}

export interface FreeApiKeySlotStatus {
  slot: string;
  label: string;
  hint: string;
  configured: boolean;
  masked?: string | null;
}

export interface FreeToolsCatalogResponse {
  tools: FreeToolDefinition[];
  key_slots: FreeApiKeySlotStatus[];
}

export interface SelfQueryResponse {
  handled: boolean;
  intent: string;
  stage?: string;
  reply?: string;
  data?: Record<string, any>;
}

export interface AIRouteDecision {
  selected_model: string;
  display_name: string;
  route_category: string;
  reason: string;
  admitted: boolean;
  admission_note?: string | null;
  fallback_triggered?: boolean;
  fallback_reason_type?: 'cpu' | 'ram' | 'both' | 'resource' | null;
  fallback_notification?: string | null;
  notifications_muted?: boolean;
  requires_confirmation: boolean;
  is_task_override?: boolean;
  capabilities?: string[];
  hardware_tier?: string;
  permissions_used: string[];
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

export interface FileUndoBatch {
  batch_id: string;
  batch_label: string;
  folder_key: string;
  total_files: number;
  active_files: number;
  undone_files: number;
  created_at: string;
  expires_at: string;
  can_undo: boolean;
}

export interface DesktopWindowInfo {
  hwnd: number;
  pid: number;
  title: string;
  executable_path: string;
  exe_name: string;
}

export interface DesktopControlInfo {
  name: string;
  control_type: string;
  automation_id: string;
  is_enabled: boolean;
  is_password: boolean;
}

export interface DesktopInspectResponse {
  window: DesktopWindowInfo;
  input_source: 'ui_tree';
  untrusted_data: boolean;
  controls_count: number;
  controls: DesktopControlInfo[];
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
  hardware_tier?: 'compact' | 'balanced' | 'workstation';
  hardware_tier_label?: string;
  recommended_max_model_gb?: number;
  timestamp: number;
}

export interface ResourceRamBounds {
  min_ram_gb: number;
  max_ram_gb: number;
  detected_total_ram_gb: number | null;
  presets_gb: number[];
}

export interface ResourceCpuBounds {
  min_cpu_percent: number;
  max_cpu_percent: number;
}

export interface ResourceLimits {
  max_cpu_percent: number;
  min_ram_gb: number;
  max_concurrent_tasks: number;
  mute_resource_notifications?: boolean;
  active_workers: string[];
  ram_bounds?: ResourceRamBounds;
  cpu_bounds?: ResourceCpuBounds;
  hard_boundaries?: {
    max_cpu_percent: number;
    min_ram_gb: number;
  };
}

export type CompanionEyeState = 'idle' | 'blink' | 'look_left' | 'look_right' | 'listening' | 'processing' | 'speaking' | 'happy';

export interface VoiceSettings {
  tts_enabled: boolean;
  speak_main_chat: boolean;
  stt_model: 'tiny' | 'base' | 'base.en' | 'small';
  tts_rate: number;
  preferred_tts: 'auto' | 'kokoro' | 'piper' | 'sapi5';
}

export interface VoiceStatus {
  mode: 'push_to_talk_only';
  passive_listening: boolean;
  is_speaking: boolean;
  is_transcribing: boolean;
  last_stt_ms: number | null;
  last_tts_ms: number | null;
  last_stt_engine: string | null;
  last_tts_engine: string | null;
  limits: {
    max_audio_bytes: number;
    max_text_chars: number;
  };
  engines: {
    stt: {
      ready: boolean;
      active_engine: string | null;
      installed_engines: string[];
      sounddevice_ready?: boolean;
      install_hint?: string | null;
    };
    tts: {
      ready: boolean;
      active_engine: string | null;
      installed_engines: string[];
      install_hint?: string | null;
    };
  };
  settings: VoiceSettings;
}

export interface VoiceTranscribeResponse {
  text: string;
  language: string;
  engine: string;
  model: string;
  stt_ms: number;
  input_source: string;
}

export interface VoiceSpeakResponse {
  started: boolean;
  engine: string | null;
  truncated: boolean;
  chars?: number;
  reason?: string;
}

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
  capabilities?: string[];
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
    getBackendUrl?: () => Promise<string | null>;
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
    pickExecutable?: () => Promise<{ displayName?: string; executablePath?: string; error?: string } | null>;
    openModelsFolder?: () => Promise<string>;
    importGgufModel?: () => Promise<{ fileName?: string; destPath?: string; error?: string } | null>;
  };
  companion: {
    onStateChange: (callback: (state: any) => void) => () => void;
    sendAction: (action: string, payload?: any) => void;
    setExpanded?: (opts: boolean | { expanded: boolean; width?: number; height?: number }) => void;
    close?: () => void;
    reportBackgroundTask?: (task: BackgroundTaskState) => void;
  };
}

declare global {
  interface Window {
    nexusAPI?: NexusBridge;
  }
}
