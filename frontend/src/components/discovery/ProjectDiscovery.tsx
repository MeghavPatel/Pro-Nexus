import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  CheckCircle2,
  HelpCircle,
  ArrowRight,
  RefreshCw,
  FileText,
  AlertCircle,
  Plus,
  ShieldCheck
} from 'lucide-react';
import { api } from '../../services/api';
import { DiscoverySession, DiscoveryQuestion, ProjectSpecification } from '../../types';

export const ProjectDiscovery: React.FC = () => {
  const [session, setSession] = useState<DiscoverySession | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<DiscoveryQuestion | null>(null);
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [customText, setCustomText] = useState('');
  const [initialPrompt, setInitialPrompt] = useState('I want to build an e-commerce app and website.');
  const [projectTitle, setProjectTitle] = useState('My Next E-Commerce');
  const [specification, setSpecification] = useState<ProjectSpecification | null>(null);
  const [isApproved, setIsApproved] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const startSession = async () => {
    setIsLoading(true);
    try {
      const s = await api.discovery.start(projectTitle, initialPrompt);
      setSession(s);
      setCurrentQuestion(s.current_question || null);
      setSelectedChoices([]);
      setCustomText('');
      setSpecification(null);
      setIsApproved(false);
    } finally {
      setIsLoading(false);
    }
  };

  const submitAnswer = async (isConfirmed: boolean = true) => {
    if (!session || !currentQuestion) return;

    let answerVal: any = selectedChoices;
    if (currentQuestion.type === 'choice') {
      answerVal = selectedChoices[0] || customText || 'Not sure';
    } else if (currentQuestion.type === 'text') {
      answerVal = customText;
    } else if (selectedChoices.length === 0 && customText) {
      answerVal = [customText];
    }

    setIsLoading(true);
    try {
      const res = await api.discovery.submitAnswer(
        session.session_id,
        currentQuestion.id,
        currentQuestion.text,
        currentQuestion.type,
        answerVal,
        isConfirmed
      );

      if (res.status === 'completed' && res.specification) {
        setSpecification(res.specification);
        setCurrentQuestion(null);
      } else if (res.next_question) {
        setCurrentQuestion(res.next_question);
        setSelectedChoices([]);
        setCustomText('');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleOption = (opt: string) => {
    if (currentQuestion?.type === 'choice') {
      setSelectedChoices([opt]);
    } else {
      setSelectedChoices(prev =>
        prev.includes(opt) ? prev.filter(x => x !== opt) : [...prev, opt]
      );
    }
  };

  const handleApprove = () => {
    setIsApproved(true);
    // Create new project from confirmed spec
    if (specification) {
      api.projects.create(specification.title, specification.initial_goal, specification);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 select-none">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Title & Vision Banner */}
        <div className="space-y-1.5 pb-4 border-b border-black/10 dark:border-white/10">
          <div className="flex items-center gap-2.5 text-spatial-ink">
            <div className="w-8 h-8 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center text-spatial-teal">
              <Sparkles className="w-4 h-4" />
            </div>
            <h1 className="text-[19px] font-semibold tracking-tight">Project Discovery Engine</h1>
          </div>
          <p className="text-[12.5px] text-spatial-muted leading-relaxed">
            NEXUS identifies missing requirements through adaptive, contextual inquiry rather than static questionnaires.
            Every answer distinguishes between confirmed technical decisions and flexible assumptions.
          </p>
        </div>

        {/* Start Session Input (if no active session) */}
        {!session && (
          <div className="vision-pill rounded-3xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-spatial-ink">Initialize Discovery Session</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-spatial-muted block mb-1">Project Working Title</label>
                <input
                  type="text"
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  className="w-full vision-field rounded-2xl px-3.5 py-2 text-xs text-spatial-ink focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-spatial-muted block mb-1">Initial Vision / User Prompt</label>
                <textarea
                  rows={3}
                  value={initialPrompt}
                  onChange={(e) => setInitialPrompt(e.target.value)}
                  placeholder="Describe what you want to build (e.g. 'I want to build an e-commerce app and website')"
                  className="w-full vision-field rounded-2xl px-3.5 py-2.5 text-xs text-spatial-ink focus:outline-none resize-none"
                />
              </div>
            </div>
            <button
              onClick={startSession}
              disabled={isLoading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 transition-all shadow-sm disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Begin Adaptive Discovery</span>
            </button>
          </div>
        )}

        {/* Active Adaptive Question View */}
        {session && currentQuestion && (
          <div className="vision-pill rounded-3xl p-6 space-y-5 animate-in fade-in duration-200">
            <div className="flex items-center justify-between text-xs text-spatial-muted pb-2 border-b border-black/10 dark:border-white/10">
              <span className="capitalize text-spatial-teal font-mono font-medium">Category: {currentQuestion.category}</span>
              <span>Question {currentQuestion.type === 'multiselect' ? '(Multi-Select)' : '(Single-Choice)'}</span>
            </div>

            <h3 className="text-base font-semibold text-spatial-ink leading-snug">
              {currentQuestion.text}
            </h3>

            {/* Options */}
            <div className="space-y-2.5">
              {currentQuestion.options?.map((opt) => {
                const isSelected = selectedChoices.includes(opt);
                return (
                  <div
                    key={opt}
                    onClick={() => handleToggleOption(opt)}
                    className={`p-3.5 rounded-2xl border text-xs cursor-pointer transition-all duration-150 flex items-center justify-between ${
                      isSelected
                        ? 'bg-sky-500/12 border-sky-500/35 text-spatial-ink font-medium shadow-sm'
                        : 'vision-field text-spatial-muted hover:text-spatial-ink'
                    }`}
                  >
                    <span>{opt}</span>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-spatial-teal shrink-0" />}
                  </div>
                );
              })}
            </div>

            {/* Custom text or Not sure */}
            {currentQuestion.allow_custom && (
              <div className="pt-2">
                <input
                  type="text"
                  placeholder="Other specific requirement or custom answer..."
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  className="w-full vision-field rounded-full px-4 py-2 text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-black/10 dark:border-white/10">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => submitAnswer(false)}
                  className="px-3.5 py-2 rounded-full text-xs text-spatial-muted hover:text-spatial-ink vision-field"
                  title="Mark as assumption rather than permanent requirement"
                >
                  Accept as Assumption
                </button>
                <button
                  onClick={() => submitAnswer(false)}
                  className="px-3.5 py-2 rounded-full text-xs text-spatial-muted hover:text-spatial-ink"
                >
                  Not sure / Skip
                </button>
              </div>

              <button
                onClick={() => submitAnswer(true)}
                className="flex items-center gap-2 px-5 py-2 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 transition-all"
              >
                <span>Confirm Decision</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Generated Project Specification View */}
        {specification && (
          <div className="vision-pill rounded-3xl p-6 space-y-6 animate-in fade-in duration-300">
            <div className="flex items-center justify-between pb-3 border-b border-black/10 dark:border-white/10">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-spatial-teal" />
                <h2 className="text-base font-semibold text-spatial-ink">Structured Project Specification</h2>
              </div>
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${isApproved ? 'bg-emerald-500/10 text-spatial-green border-emerald-500/25' : 'bg-amber-500/10 text-spatial-amber border-amber-500/25'}`}>
                {isApproved ? 'Approved for Implementation' : 'Pending User Approval'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Confirmed Requirements */}
              <div className="vision-field rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold text-spatial-green flex items-center gap-1.5 uppercase tracking-wider">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed Decisions ({specification.confirmed_decisions.length})
                </h3>
                <div className="space-y-2">
                  {specification.confirmed_decisions.map((cd, i) => (
                    <div key={i} className="text-xs p-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] space-y-0.5">
                      <p className="text-spatial-muted font-medium">{cd.question}</p>
                      <p className="text-spatial-teal font-mono text-[11px] font-semibold">
                        {Array.isArray(cd.decision) ? cd.decision.join(', ') : cd.decision}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Assumptions */}
              <div className="vision-field rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold text-spatial-amber flex items-center gap-1.5 uppercase tracking-wider">
                  <AlertCircle className="w-3.5 h-3.5" /> Tracked Assumptions ({specification.assumptions.length})
                </h3>
                <div className="space-y-2">
                  {specification.assumptions.length === 0 ? (
                    <p className="text-xs text-spatial-muted italic">No unconfirmed assumptions remaining.</p>
                  ) : (
                    specification.assumptions.map((as, i) => (
                      <div key={i} className="text-xs p-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] space-y-0.5">
                        <p className="text-spatial-muted font-medium">{as.question}</p>
                        <p className="text-spatial-amber text-[11px] font-medium">{String(as.decision)}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Architecture Plan */}
            <div className="vision-field rounded-2xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-spatial-teal uppercase tracking-wider">
                Recommended Architecture
              </h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-spatial-muted block">Frontend:</span>
                  <span className="text-spatial-ink font-mono text-[11px]">{specification.recommended_architecture.frontend}</span>
                </div>
                <div>
                  <span className="text-spatial-muted block">Backend:</span>
                  <span className="text-spatial-ink font-mono text-[11px]">{specification.recommended_architecture.backend}</span>
                </div>
                <div>
                  <span className="text-spatial-muted block">Database:</span>
                  <span className="text-spatial-ink font-mono text-[11px]">{specification.recommended_architecture.database}</span>
                </div>
                <div>
                  <span className="text-spatial-muted block">State Model:</span>
                  <span className="text-spatial-ink font-mono text-[11px]">{specification.recommended_architecture.state_management}</span>
                </div>
              </div>
            </div>

            {/* Approval Action */}
            <div className="flex items-center justify-between pt-3 border-t border-black/10 dark:border-white/10">
              <button
                onClick={startSession}
                className="flex items-center gap-1.5 text-xs text-spatial-muted hover:text-spatial-ink"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Start New Discovery
              </button>

              {!isApproved ? (
                <button
                  onClick={handleApprove}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white font-semibold text-xs transition-all shadow-md"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Approve Specification</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs text-spatial-green font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Specification Approved & Saved</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
