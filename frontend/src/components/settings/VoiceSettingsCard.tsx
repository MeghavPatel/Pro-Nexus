import React, { useEffect, useState } from 'react';
import { Mic, Play, ShieldCheck, Square, Volume2 } from 'lucide-react';
import { api } from '../../services/api';
import { VoiceStatus } from '../../types';

export const VoiceSettingsCard: React.FC = () => {
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [speakingTest, setSpeakingTest] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void api.voice.status().then(setVoice);
  }, []);

  const updateSetting = async (patch: Partial<VoiceStatus['settings']>) => {
    if (!voice) return;
    setNotice(null);
    setSaving(true);
    try {
      const res = await api.voice.updateSettings(patch);
      if (res?.voice) {
        setVoice(res.voice);
      } else {
        setVoice((prev) =>
          prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to update voice settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTestVoice = async () => {
    setNotice(null);
    try {
      if (speakingTest) {
        await api.voice.stop();
        setSpeakingTest(false);
        return;
      }
      setSpeakingTest(true);
      const res = await api.voice.speak(
        'NEXUS local voice output is active and ready for Push to Talk.',
        'voice',
        true
      );
      if (!res.started) {
        setSpeakingTest(false);
        setNotice(res.reason || 'Voice playback did not start.');
      } else {
        setTimeout(() => setSpeakingTest(false), 5000);
      }
    } catch (err) {
      setSpeakingTest(false);
      setNotice(err instanceof Error ? err.message : 'TTS playback unavailable');
    }
  };

  const sttReady = voice?.engines?.stt?.ready ?? false;
  const ttsReady = voice?.engines?.tts?.ready ?? false;

  return (
    <div className="vision-pill rounded-3xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-spatial-ink flex items-center gap-2">
            <Mic className="w-4 h-4 text-spatial-teal" /> Voice Intelligence (Push-to-Talk &amp; Local TTS)
          </h2>
          <p className="text-[11.5px] text-spatial-muted mt-0.5">
            Shortcut <span className="font-mono font-semibold text-spatial-ink">Alt+Shift+V</span> or Mic button. Zero background microphone listening.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-spatial-green">
          <ShieldCheck className="w-3.5 h-3.5" />
          Push-to-Talk Only
        </span>
      </div>

      {/* Engine Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="vision-field rounded-2xl p-3 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-spatial-muted">Speech-to-Text (STT)</span>
            <span className={sttReady ? 'text-spatial-green font-semibold' : 'text-spatial-amber font-semibold'}>
              {sttReady ? voice?.engines.stt.active_engine : 'Not installed'}
            </span>
          </div>
          {voice?.engines?.stt?.install_hint && (
            <p className="text-[11px] text-spatial-muted">{voice.engines.stt.install_hint}</p>
          )}
        </div>

        <div className="vision-field rounded-2xl p-3 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-spatial-muted">Text-to-Speech (TTS)</span>
            <span className={ttsReady ? 'text-spatial-green font-semibold' : 'text-spatial-amber font-semibold'}>
              {ttsReady ? voice?.engines.tts.active_engine : 'Unavailable'}
            </span>
          </div>
          {voice?.engines?.tts?.install_hint && (
            <p className="text-[11px] text-spatial-muted">{voice.engines.tts.install_hint}</p>
          )}
        </div>
      </div>

      {/* Policy Controls */}
      {voice && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-medium text-spatial-ink block">
                Speak Mini Blob Voice Replies Automatically
              </span>
              <span className="text-[11px] text-spatial-muted">
                Reads short replies aloud when you ask NEXUS via Push-to-Talk in Dynamic Island.
              </span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void updateSetting({ tts_enabled: !voice.settings.tts_enabled })}
              className={`px-3.5 py-1.5 rounded-full border text-xs font-semibold shrink-0 transition-colors ${
                voice.settings.tts_enabled
                  ? 'bg-spatial-teal/15 border-spatial-teal/35 text-spatial-teal'
                  : 'vision-field text-spatial-ink hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
              }`}
            >
              {voice.settings.tts_enabled ? 'Enabled' : 'Muted'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-medium text-spatial-ink block">
                Auto-Speak Full Workspace Chat Replies
              </span>
              <span className="text-[11px] text-spatial-muted">
                Keep off while coding; you can always click Read Aloud on any message individually.
              </span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void updateSetting({ speak_main_chat: !voice.settings.speak_main_chat })}
              className={`px-3.5 py-1.5 rounded-full border text-xs font-semibold shrink-0 transition-colors ${
                voice.settings.speak_main_chat
                  ? 'bg-spatial-blue/15 border-spatial-blue/35 text-spatial-blue'
                  : 'vision-field text-spatial-ink hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
              }`}
            >
              {voice.settings.speak_main_chat ? 'On' : 'Silent'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="text-xs text-spatial-muted block mb-1">Offline Whisper STT Tier</label>
              <select
                value={voice.settings.stt_model}
                disabled={saving}
                onChange={(e) =>
                  void updateSetting({ stt_model: e.target.value as VoiceStatus['settings']['stt_model'] })
                }
                className="w-full px-3.5 py-2 rounded-2xl vision-field text-xs text-spatial-ink focus:outline-none"
              >
                <option value="tiny">tiny (~150 MB RAM, fastest English)</option>
                <option value="base">base (~220 MB RAM, balanced English/Hinglish)</option>
                <option value="base.en">base.en (~200 MB RAM, crisp English)</option>
                <option value="small">small (~480 MB RAM, best Hinglish/Hindi)</option>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs text-spatial-muted mb-1">
                <span>Speech Rate</span>
                <span className="font-mono font-semibold text-spatial-ink">{voice.settings.tts_rate} WPM</span>
              </div>
              <input
                type="range"
                min={110}
                max={260}
                step={5}
                value={voice.settings.tts_rate}
                onChange={(e) =>
                  setVoice((prev) =>
                    prev
                      ? { ...prev, settings: { ...prev.settings, tts_rate: Number(e.target.value) } }
                      : prev
                  )
                }
                onMouseUp={() => void updateSetting({ tts_rate: voice.settings.tts_rate })}
                onTouchEnd={() => void updateSetting({ tts_rate: voice.settings.tts_rate })}
                className="w-full accent-spatial-teal cursor-pointer mt-1.5"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              disabled={!ttsReady}
              onClick={() => void handleTestVoice()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-medium text-spatial-ink disabled:opacity-40 transition-colors"
            >
              {speakingTest ? (
                <>
                  <Square className="w-3 h-3 text-spatial-red fill-current" />
                  <span>Stop Test Voice</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-spatial-teal" />
                  <Play className="w-3 h-3" />
                  <span>Test Offline Voice</span>
                </>
              )}
            </button>
            {notice && <span className="text-[11px] text-spatial-amber">{notice}</span>}
          </div>
        </div>
      )}
    </div>
  );
};
