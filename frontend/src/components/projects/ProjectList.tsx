import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clipboard,
  Code2,
  Compass,
  FileCode2,
  FolderGit2,
  FolderOpen,
  HelpCircle,
  Lightbulb,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkles,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import {
  ClipboardExplainResponse,
  Project,
  ProjectAdvisorResponse,
  WorkspaceFileEntry,
  WorkspaceFileReadResponse,
  WorkspaceIntelligenceResponse
} from '../../types';
import { FileFinderOrganizerCard } from './FileFinderOrganizerCard';

interface ProjectListProps {
  onSelectProject: (p: Project) => void;
  onStartDiscovery: () => void;
  onAskCodeQuestion?: (prompt: string) => void;
  selectedModel?: string;
}

const STARTER_IDEAS = [
  'Build an e-commerce store with payments',
  'Create a SaaS analytics dashboard for teams',
  'Build a local-first AI developer desktop tool',
  'Mobile habit & expense tracker app',
];

export const ProjectList: React.FC<ProjectListProps> = ({
  onSelectProject,
  onStartDiscovery,
  onAskCodeQuestion,
  selectedModel = 'gemma3:1b',
}) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');

  // Developer Project Planner & Option Advisor
  const [advisorIdea, setAdvisorIdea] = useState('');
  const [advisorConstraints, setAdvisorConstraints] = useState('');
  const [advisorAnswers, setAdvisorAnswers] = useState<Record<string, string>>({});
  const [advisorFollowUp, setAdvisorFollowUp] = useState('');
  const [advisorResult, setAdvisorResult] = useState<ProjectAdvisorResponse | null>(null);
  const [advisorLoading, setAdvisorLoading] = useState(false);
  const [advisorError, setAdvisorError] = useState<string | null>(null);
  const [advisorSavedNotice, setAdvisorSavedNotice] = useState<string | null>(null);

  // Read-only local project folder helper
  const [folderPath, setFolderPath] = useState('');
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [intelligence, setIntelligence] = useState<WorkspaceIntelligenceResponse | null>(null);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [selectedFile, setSelectedFile] = useState<WorkspaceFileReadResponse | null>(null);
  const [codeQuestion, setCodeQuestion] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [clipboardDiagnosis, setClipboardDiagnosis] = useState<ClipboardExplainResponse | null>(null);
  const [explainingClipboard, setExplainingClipboard] = useState(false);

  const loadProjects = async () => {
    const list = await api.projects.list();
    setProjects(list);
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;
    await api.projects.create(projectName.trim(), projectDesc.trim());
    setProjectName('');
    setProjectDesc('');
    setShowCreateModal(false);
    await loadProjects();
  };

  const inspectFolder = async (pathToOpen: string) => {
    if (!pathToOpen.trim()) return;
    setFolderError(null);
    setLoadingFolder(true);
    setSelectedFile(null);
    try {
      const [tree, intel] = await Promise.all([
        api.workspace.tree(pathToOpen.trim()),
        api.workspace.intelligence(pathToOpen.trim(), symbolQuery),
      ]);
      setFolderPath(tree.root_path);
      setFiles(tree.files);
      setIntelligence(intel);
    } catch (err: any) {
      setFolderError(err.message || 'Could not inspect folder.');
      setFiles([]);
      setIntelligence(null);
    } finally {
      setLoadingFolder(false);
    }
  };

  const handleSymbolSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath) return;
    try {
      const intel = await api.workspace.intelligence(folderPath, symbolQuery);
      setIntelligence(intel);
    } catch (err: any) {
      setFolderError(err.message || 'Code search failed.');
    }
  };

  const handleExplainClipboardError = async () => {
    setFolderError(null);
    setExplainingClipboard(true);
    try {
      let clipText = '';
      if (window.nexusAPI?.system?.readClipboardText) {
        clipText = await window.nexusAPI.system.readClipboardText();
      } else if (navigator.clipboard?.readText) {
        clipText = await navigator.clipboard.readText();
      }
      if (!clipText || !clipText.trim()) {
        setFolderError('Clipboard is empty. Copy an error or stack trace first.');
        return;
      }
      const diag = await api.workspace.explainClipboard(clipText.trim(), folderPath || undefined, false);
      setClipboardDiagnosis(diag);
    } catch (err: any) {
      setFolderError(err?.message || 'Could not explain clipboard error.');
    } finally {
      setExplainingClipboard(false);
    }
  };

  const handlePickFolder = async () => {
    if (window.nexusAPI?.system?.pickFolder) {
      const picked = await window.nexusAPI.system.pickFolder();
      if (picked) {
        await inspectFolder(picked);
      }
    }
  };

  const handleSelectFile = async (relPath: string) => {
    if (!folderPath) return;
    setFolderError(null);
    try {
      const res = await api.workspace.read(folderPath, relPath);
      setSelectedFile(res);
    } catch (err: any) {
      setFolderError(err.message || 'Could not read file.');
    }
  };

  const handleSendToCodingAI = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !onAskCodeQuestion) return;
    const question =
      codeQuestion.trim() || 'Explain what this file does and highlight any potential improvements or bugs.';
    const fullPrompt =
      `[Read-Only Folder: ${folderPath}]\n` +
      `[File: ${selectedFile.relative_path}]\n\n` +
      `\`\`\`\n${selectedFile.content}\n\`\`\`\n\n${question}`;
    setCodeQuestion('');
    onAskCodeQuestion(fullPrompt);
  };

  const runProjectAdvisor = async (customFollowUp?: string) => {
    const trimmedIdea = advisorIdea.trim();
    if (!trimmedIdea || advisorLoading) return;
    setAdvisorError(null);
    setAdvisorSavedNotice(null);
    setAdvisorLoading(true);
    try {
      const res = await api.projects.advise({
        idea: trimmedIdea,
        constraints: advisorConstraints.trim() || undefined,
        answers: advisorAnswers,
        follow_up_question: (customFollowUp ?? advisorFollowUp).trim() || undefined,
        model_name: selectedModel,
        use_ai: true,
      });
      setAdvisorResult(res);
    } catch (err: any) {
      setAdvisorError(err?.message || 'Could not generate project advice right now.');
    } finally {
      setAdvisorLoading(false);
    }
  };

  const handleSaveAdvisorAsProject = async () => {
    if (!advisorResult) return;
    const title = advisorResult.idea.slice(0, 60);
    await api.projects.create(
      title,
      advisorResult.recommendation.verdict,
      {
        title,
        initial_goal: advisorResult.idea,
        recommended_option: advisorResult.recommendation.winner_name,
        why_better: advisorResult.recommendation.why_better,
        options: advisorResult.options,
        step_by_step_plan: advisorResult.step_by_step_plan,
      }
    );
    await loadProjects();
    setAdvisorSavedNotice(`Saved "${title}" to Managed Projects.`);
  };

  const handleSendPlanToChat = () => {
    if (!advisorResult || !onAskCodeQuestion) return;
    const stepsTxt = advisorResult.step_by_step_plan
      .map((s) => `${s.step}. ${s.title}: ${s.details}`)
      .join('\n');
    const prompt =
      `Help me start implementing this project plan:\n` +
      `Goal: ${advisorResult.idea}\n` +
      `Chosen Approach: ${advisorResult.recommendation.winner_name}\n` +
      `Why it wins: ${advisorResult.recommendation.why_better}\n\n` +
      `Roadmap:\n${stepsTxt}\n\n` +
      `Let's start with Step 1 and create the concrete implementation outline.`;
    onAskCodeQuestion(prompt);
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 select-none">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/10 dark:border-white/10">
          <div>
            <div className="flex items-center gap-2.5 text-spatial-ink">
              <div className="w-8 h-8 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center text-spatial-teal">
                <FolderGit2 className="w-4 h-4" />
              </div>
              <h1 className="text-[19px] font-semibold tracking-tight">Project Planner, Ideas &amp; Code Helper</h1>
            </div>
            <p className="text-[12.5px] text-spatial-muted mt-1">
              Plan projects, compare implementation options, answer guiding questions, see which option is better, or inspect local code read-only.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStartDiscovery}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-medium text-spatial-ink transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-spatial-teal" />
              <span>Guided Wizard</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 transition-all shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Developer Project Planner, Idea Generator & Option Comparator */}
        <div className="vision-pill rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-spatial-teal" />
              <h2 className="text-sm font-semibold text-spatial-ink">Developer Project Planner &amp; Option Advisor</h2>
            </div>
            <span className="text-[11px] text-spatial-muted">
              Compares options, asks developer questions &amp; explains which option is better
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runProjectAdvisor();
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={advisorIdea}
                onChange={(e) => setAdvisorIdea(e.target.value)}
                placeholder="What do you want to build or decide? (e.g. SaaS dashboard, local AI tool, e-commerce app)"
                className="md:col-span-2 h-10 px-4 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
              />
              <input
                type="text"
                value={advisorConstraints}
                onChange={(e) => setAdvisorConstraints(e.target.value)}
                placeholder="Constraints (e.g. Solo dev, 2 weeks, low cost)"
                className="h-10 px-4 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {STARTER_IDEAS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setAdvisorIdea(sample)}
                    className="text-[11px] px-3 py-1 rounded-full vision-field text-spatial-muted hover:text-spatial-ink transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={!advisorIdea.trim() || advisorLoading}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv hover:opacity-90 disabled:opacity-40 text-xs font-semibold shrink-0 transition-all"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{advisorLoading ? 'Analyzing Options...' : 'Plan & Compare Options'}</span>
              </button>
            </div>
          </form>

          {advisorError && (
            <p className="text-xs text-spatial-red bg-red-500/10 border border-red-500/25 rounded-2xl px-3.5 py-2">
              {advisorError}
            </p>
          )}

          {advisorResult && (
            <div className="space-y-4 pt-2 border-t border-black/10 dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-spatial-ink">{advisorResult.project_summary}</p>
                <span className="text-[10.5px] font-mono px-2.5 py-0.5 rounded-full vision-field text-spatial-muted">
                  {advisorResult.mode === 'ai_assisted' ? `AI (${advisorResult.model_used})` : 'Architect Engine'}
                </span>
              </div>

              {/* Clarifying Questions for the Developer */}
              <div className="rounded-2xl vision-field p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-spatial-ink flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-spatial-teal" />
                    Guiding Questions (Click or answer to refine which option wins)
                  </span>
                  <button
                    type="button"
                    onClick={() => void runProjectAdvisor()}
                    disabled={advisorLoading}
                    className="px-3 py-1 rounded-full bg-spatial-ink text-spatial-inv text-[11px] font-semibold hover:opacity-90 disabled:opacity-40"
                  >
                    {advisorLoading ? 'Updating...' : 'Refine Plan with Answers'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {advisorResult.clarifying_questions.map((q) => (
                    <div key={q.id} className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-2">
                      <p className="text-[11.5px] font-semibold text-spatial-ink leading-snug">{q.question}</p>
                      <p className="text-[10.5px] text-spatial-muted">{q.why_it_matters}</p>
                      <div className="flex flex-wrap gap-1">
                        {q.suggested_answers.map((ans) => {
                          const picked = advisorAnswers[q.id] === ans;
                          return (
                            <button
                              key={ans}
                              type="button"
                              onClick={() =>
                                setAdvisorAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: picked ? '' : ans,
                                }))
                              }
                              className={`text-[10.5px] px-2.5 py-1 rounded-full border text-left transition-colors ${
                                picked
                                  ? 'bg-spatial-ink text-spatial-inv border-transparent font-medium'
                                  : 'vision-field text-spatial-muted hover:text-spatial-ink'
                              }`}
                            >
                              {ans}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Which Option Is Better? Verdict */}
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-spatial-green flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Which Option Is Better? — {advisorResult.recommendation.verdict}
                  </span>
                </div>
                <p className="text-xs text-spatial-ink leading-relaxed">{advisorResult.recommendation.why_better}</p>
                <p className="text-[11px] text-spatial-muted">{advisorResult.recommendation.when_to_pick_alternatives}</p>
              </div>

              {/* Side-by-Side Options */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {advisorResult.options.map((opt) => {
                  const isWinner = opt.id === advisorResult.recommendation.winner_option_id;
                  return (
                    <div
                      key={opt.id}
                      className={`rounded-2xl p-4 space-y-2.5 border ${
                        isWinner
                          ? 'vision-field ring-2 ring-emerald-500/45 border-emerald-500/35'
                          : 'vision-field border-transparent'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-xs font-semibold text-spatial-ink leading-snug">{opt.name}</h3>
                        {isWinner && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-spatial-green font-semibold shrink-0">
                            Best Fit
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-spatial-muted">{opt.tagline}</p>

                      <div className="flex flex-wrap gap-1">
                        {opt.stack.map((tech) => (
                          <span
                            key={tech}
                            className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20 text-spatial-teal font-mono"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>

                      <div className="text-[10.5px] font-mono text-spatial-muted">
                        Effort: <span className="text-spatial-ink font-semibold">{opt.effort}</span> · Cost:{' '}
                        <span className="text-spatial-ink font-semibold">{opt.cost}</span>
                      </div>

                      <div className="space-y-1 text-[11px]">
                        <div className="font-semibold text-spatial-green">Pros</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-spatial-ink/90">
                          {opt.pros.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                        <div className="font-semibold text-spatial-amber pt-1">Trade-offs</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-spatial-muted">
                          {opt.cons.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Follow-Up Question Input + Answer */}
              <div className="rounded-2xl vision-field p-4 space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runProjectAdvisor(advisorFollowUp);
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <MessageSquare className="w-4 h-4 text-spatial-teal shrink-0" />
                  <input
                    type="text"
                    value={advisorFollowUp}
                    onChange={(e) => setAdvisorFollowUp(e.target.value)}
                    placeholder="Ask a question (e.g. 'Which option is better for zero budget?' or 'How do I start?')"
                    className="flex-1 min-w-[220px] h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!advisorFollowUp.trim() || advisorLoading}
                    className="h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                  >
                    Ask Advisor
                  </button>
                </form>

                {advisorResult.follow_up_answer && (
                  <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-3 text-xs text-spatial-ink whitespace-pre-wrap leading-relaxed">
                    {advisorResult.follow_up_answer}
                  </div>
                )}
              </div>

              {/* Step-by-Step Guide & Actions */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {advisorResult.step_by_step_plan.map((s) => (
                    <div key={s.step} className="rounded-2xl vision-field p-3 space-y-0.5">
                      <span className="text-[10px] font-mono font-semibold text-spatial-teal">STEP {s.step}</span>
                      <div className="text-[11.5px] font-semibold text-spatial-ink">{s.title}</div>
                      <p className="text-[10.5px] text-spatial-muted leading-snug">{s.details}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {advisorSavedNotice ? (
                  <span className="text-xs font-medium text-spatial-green">{advisorSavedNotice}</span>
                ) : (
                  <span className="text-[11px] text-spatial-muted">Save this architecture or continue building in Chat.</span>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveAdvisorAsProject()}
                    className="px-4 py-2 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-semibold text-spatial-ink"
                  >
                    Save as Project
                  </button>
                  {onAskCodeQuestion && (
                    <button
                      type="button"
                      onClick={handleSendPlanToChat}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-spatial-ink text-spatial-inv text-xs font-semibold hover:opacity-90"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Continue in Chat</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Batch 3: Safe File Finder & Organizer */}
        <FileFinderOrganizerCard />

        {/* Read-Only Folder Code Helper */}
        <div className="vision-pill rounded-3xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Code2 className="w-4 h-4 text-spatial-teal" />
              <h2 className="text-sm font-semibold text-spatial-ink">Read-Only Project Folder Helper</h2>
              <button
                type="button"
                onClick={() => void handleExplainClipboardError()}
                disabled={explainingClipboard}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[11px] font-medium text-spatial-ink disabled:opacity-50"
              >
                <Clipboard className="w-3 h-3 text-spatial-teal" />
                <span>{explainingClipboard ? 'Parsing...' : 'Explain Clipboard Error'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 max-w-lg">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="Choose or paste a folder path..."
                className="flex-1 h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
              />
              {window.nexusAPI?.system?.pickFolder && (
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="flex items-center gap-1.5 h-9 px-3.5 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-medium text-spatial-ink shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-spatial-teal" />
                  <span>Browse</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void inspectFolder(folderPath)}
                disabled={!folderPath.trim() || loadingFolder}
                className="h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv hover:opacity-90 disabled:opacity-35 text-xs font-semibold shrink-0 transition-all"
              >
                {loadingFolder ? 'Reading...' : 'Open'}
              </button>
            </div>
          </div>

          {folderError && (
            <p className="text-xs text-spatial-red bg-red-500/10 border border-red-500/25 rounded-2xl px-3.5 py-2">
              {folderError}
            </p>
          )}

          {clipboardDiagnosis && (
            <div className="rounded-2xl vision-field p-3.5 space-y-2 border border-amber-500/25">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-spatial-amber">{clipboardDiagnosis.headline}</span>
                <button
                  type="button"
                  onClick={() => setClipboardDiagnosis(null)}
                  className="p-1 text-spatial-muted hover:text-spatial-ink"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {clipboardDiagnosis.suggestions.map((s, idx) => (
                <p key={idx} className="text-[11.5px] text-spatial-ink/90">{s}</p>
              ))}
              {clipboardDiagnosis.locations.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {clipboardDiagnosis.locations.map((loc, idx) => (
                    <div key={`${loc.path}-${loc.line}-${idx}`} className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-2 text-[11px] font-mono">
                      <div className="text-spatial-teal font-semibold">{loc.path}:{loc.line}</div>
                      {loc.snippet && (
                        <pre className="mt-1 text-[10.5px] text-spatial-muted whitespace-pre-wrap">{loc.snippet}</pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {intelligence && (
            <div className="rounded-2xl vision-field p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11.5px] font-semibold text-spatial-ink">
                    {intelligence.folder_name} ({intelligence.file_count} files{intelligence.truncated ? '+' : ''})
                  </span>
                  {intelligence.detected_stack.map((s) => (
                    <span key={s} className="text-[10px] px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/25 text-spatial-teal font-medium">
                      {s}
                    </span>
                  ))}
                </div>

                <form onSubmit={handleSymbolSearch} className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-spatial-muted absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={symbolQuery}
                      onChange={(e) => setSymbolQuery(e.target.value)}
                      placeholder="Search code / symbol..."
                      className="h-7 pl-7 pr-3 rounded-full vision-field text-[11px] text-spatial-ink placeholder:text-spatial-muted focus:outline-none w-48"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-7 px-3 rounded-full bg-spatial-ink text-spatial-inv text-[11px] font-semibold"
                  >
                    Find
                  </button>
                </form>
              </div>

              {intelligence.matches.length > 0 && (
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {intelligence.matches.map((m, idx) => (
                    <button
                      key={`${m.path}-${m.line}-${idx}`}
                      type="button"
                      onClick={() => void handleSelectFile(m.path)}
                      className="w-full text-left px-3 py-1 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[11px] font-mono text-spatial-ink flex items-center gap-2 truncate"
                    >
                      <span className="text-spatial-teal shrink-0 font-semibold">{m.path}:{m.line}</span>
                      <span className="truncate text-spatial-muted">{m.snippet}</span>
                    </button>
                  ))}
                </div>
              )}

              {intelligence.symbols && intelligence.symbols.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-spatial-muted block">
                    Indexed Functions &amp; Classes ({intelligence.symbols.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {intelligence.symbols.map((sym, idx) => (
                      <button
                        key={`${sym.path}-${sym.line}-${sym.symbol}-${idx}`}
                        type="button"
                        onClick={() => void handleSelectFile(sym.path)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.10] dark:hover:bg-white/[0.12] text-[10.5px] font-mono text-spatial-ink"
                        title={`${sym.path}:${sym.line}`}
                      >
                        <span className="text-spatial-teal">{sym.kind}</span>
                        <span>{sym.symbol}</span>
                        <span className="text-spatial-muted">:{sym.line}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {intelligence.readme_preview && !symbolQuery && (
                <details className="text-[11px] text-spatial-muted">
                  <summary className="cursor-pointer text-spatial-ink font-medium">README Overview</summary>
                  <pre className="mt-2 whitespace-pre-wrap text-[11px] text-code-ink bg-code-bg p-3 rounded-2xl max-h-32 overflow-y-auto">
                    {intelligence.readme_preview}
                  </pre>
                </details>
              )}
            </div>
          )}

          {files.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="vision-field rounded-2xl p-2 max-h-64 overflow-y-auto space-y-0.5">
                {files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => void handleSelectFile(f.path)}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-[11.5px] font-mono flex items-center gap-2 truncate transition-colors ${
                      selectedFile?.relative_path === f.path
                        ? 'bg-spatial-ink text-spatial-inv font-semibold'
                        : 'text-spatial-muted hover:text-spatial-ink hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{f.path}</span>
                  </button>
                ))}
              </div>

              <div className="md:col-span-2 flex flex-col gap-2">
                {selectedFile ? (
                  <>
                    <div className="rounded-2xl overflow-hidden shadow-sm border border-black/15 dark:border-white/10">
                      <div className="bg-code-header px-3.5 py-1.5 text-[11px] font-mono text-code-muted border-b border-white/10 flex items-center justify-between">
                        <span>{selectedFile.relative_path}</span>
                        <span>Read-Only</span>
                      </div>
                      <div className="bg-code-bg p-3.5 max-h-48 overflow-auto font-mono text-[11.5px] text-code-ink whitespace-pre">
                        {selectedFile.content}
                      </div>
                    </div>
                    <form onSubmit={handleSendToCodingAI} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={codeQuestion}
                        onChange={(e) => setCodeQuestion(e.target.value)}
                        placeholder={`Ask NEXUS about ${selectedFile.relative_path}...`}
                        className="flex-1 h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="flex items-center gap-1.5 h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs shrink-0 hover:opacity-90"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Ask AI</span>
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="h-48 rounded-2xl border border-dashed border-black/15 dark:border-white/15 flex items-center justify-center text-xs text-spatial-muted">
                    Click any file on the left to inspect read-only and ask NEXUS about it.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Saved Managed Projects */}
        <div className="space-y-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-spatial-muted px-1">
            Managed Projects ({projects.length})
          </h2>

          {projects.length === 0 ? (
            <div className="vision-pill rounded-3xl p-8 text-center space-y-2">
              <p className="text-xs text-spatial-muted">No managed projects yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onSelectProject(p)}
                  className="vision-pill hover:border-spatial-teal/40 rounded-3xl p-5 space-y-2 cursor-pointer transition-all group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full vision-field text-spatial-muted">
                      {p.status}
                    </span>
                    <ArrowRight className="w-4 h-4 text-spatial-muted group-hover:text-spatial-ink transition-colors" />
                  </div>
                  <h3 className="text-sm font-semibold text-spatial-ink">{p.name}</h3>
                  <p className="text-xs text-spatial-muted line-clamp-2">
                    {p.description || 'No description provided'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4">
            <form
              onSubmit={handleCreate}
              className="vision-glass rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-spatial-ink">Create Project</h3>
                <button type="button" onClick={() => setShowCreateModal(false)} className="text-spatial-muted hover:text-spatial-ink">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Project name"
                  className="w-full h-9 px-3.5 rounded-2xl vision-field text-xs text-spatial-ink focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  placeholder="Brief description..."
                  className="w-full p-3.5 rounded-2xl vision-field text-xs text-spatial-ink focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-1.5 rounded-full text-xs text-spatial-muted hover:text-spatial-ink hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90"
                >
                  Create
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
