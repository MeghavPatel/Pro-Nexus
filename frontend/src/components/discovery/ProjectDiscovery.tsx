import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { api } from '../../services/api';
import { DiscoveryQuestion, DiscoverySession, ProjectSpecification } from '../../types';

export const ProjectDiscovery: React.FC = () => {
  const [session, setSession] = useState<DiscoverySession | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<DiscoveryQuestion | null>(null);
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [customText, setCustomText] = useState('');
  const [initialPrompt, setInitialPrompt] = useState('I want to build a personal productivity web app.');
  const [projectTitle, setProjectTitle] = useState('New Workspace App');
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

  return (
    <div className="h-full overflow-y-auto pr-1">
      <div className="glass-card rounded-[24px] p-6 max-w-4xl mx-auto space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
            <Sparkles className="w-5 h-5" />
            Project Discovery Engine
          </h2>
          <p className="text-xs text-ink-muted mt-1">
            Adaptive Q&amp;A that separates confirmed architecture decisions from flexible assumptions.
          </p>
        </div>

        {!session && (
          <div className="rounded-2xl bg-white/80 border border-white p-5 space-y-4">
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              placeholder="Project title"
              className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink focus:outline-none focus:border-obsidian"
            />
            <textarea
              rows={3}
              value={initialPrompt}
              onChange={(e) => setInitialPrompt(e.target.value)}
              placeholder="Describe your idea..."
              className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink focus:outline-none focus:border-obsidian resize-none"
            />
            <button
              onClick={startSession}
              disabled={isLoading}
              className="px-5 py-2.5 rounded-full bg-obsidian text-white text-xs font-semibold flex items-center gap-2"
            >
              <span>{isLoading ? 'Starting...' : 'Begin Discovery'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {currentQuestion && (
          <div className="rounded-2xl bg-white/85 border border-white p-5 space-y-4">
            <div className="text-xs font-mono uppercase text-ink-subtle">{currentQuestion.category}</div>
            <h3 className="text-sm font-semibold text-ink">{currentQuestion.text}</h3>

            {currentQuestion.options && (
              <div className="flex flex-wrap gap-2">
                {currentQuestion.options.map((opt) => {
                  const selected = selectedChoices.includes(opt);
                  return (
                    <button
                      key={opt}
                      onClick={() =>
                        setSelectedChoices(
                          currentQuestion.type === 'choice'
                            ? [opt]
                            : selected
                            ? selectedChoices.filter((x) => x !== opt)
                            : [...selectedChoices, opt]
                        )
                      }
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-obsidian text-white border-obsidian'
                          : 'bg-white text-ink border-black/10 hover:border-obsidian/40'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            <input
              type="text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="Or type custom preference..."
              className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink focus:outline-none focus:border-obsidian"
            />

            <button
              onClick={() => submitAnswer(true)}
              disabled={isLoading}
              className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold"
            >
              Continue
            </button>
          </div>
        )}

        {specification && (
          <div className="rounded-2xl bg-white/85 border border-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-ink">{specification.title}</h3>
              {isApproved ? (
                <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Approved
                </span>
              ) : (
                <button
                  onClick={() => {
                    setIsApproved(true);
                    api.projects.create(specification.title, specification.initial_goal, specification);
                  }}
                  className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold"
                >
                  Approve &amp; Save Project
                </button>
              )}
            </div>
            <p className="text-xs text-ink-muted">{specification.initial_goal}</p>
          </div>
        )}
      </div>
    </div>
  );
};
