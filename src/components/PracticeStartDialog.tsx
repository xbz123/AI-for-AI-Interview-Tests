import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { PracticeKind } from '../types/practice';
import { loadVoices, pickLocalVoice } from '../lib/rehearsalVoice';

interface Props {
    onClose: () => void;
    onStart: (kind: PracticeKind) => void;
}

// The practice entry: a demo starts at once; a rehearsal first shows what it costs and checks the
// system voice that will play the interviewer.
const PracticeStartDialog: React.FC<Props> = ({ onClose, onStart }) => {
    const { t, language } = useI18n();
    const [step, setStep] = useState<'choose' | 'rehearsal'>('choose');
    const [voice, setVoice] = useState<'checking' | 'ready' | 'missing'>('checking');

    useEffect(() => {
        if (step !== 'rehearsal') return;
        let mounted = true;
        setVoice('checking');
        loadVoices(window.speechSynthesis)
            .then(voices => { if (mounted) setVoice(pickLocalVoice(voices, language) ? 'ready' : 'missing'); })
            .catch(() => { if (mounted) setVoice('missing'); });
        return () => { mounted = false; };
    }, [step, language]);

    const choice = 'w-full text-left px-4 py-3 rounded-xl border border-border-muted hover:bg-black/5 dark:hover:bg-white/10 transition-colors';
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-label={t('Practice')} onClick={event => event.stopPropagation()}
                className="w-[440px] max-w-[92vw] rounded-2xl bg-bg-elevated border border-border-subtle p-5 flex flex-col gap-3 text-text-primary shadow-xl">
                {step === 'choose' ? (
                    <>
                        <div className="text-[16px] font-medium">{t('Practice')}</div>
                        <button type="button" className={choice} onClick={() => onStart('demo')}>
                            <div className="text-[14px] font-medium">{t('Demo')}</div>
                            <div className="text-[12px] text-text-secondary">{t('Scripted interview and answers. No key, microphone or network is needed.')}</div>
                        </button>
                        <button type="button" className={choice} onClick={() => setStep('rehearsal')}>
                            <div className="text-[14px] font-medium">{t('Rehearsal')}</div>
                            <div className="text-[12px] text-text-secondary">{t('A spoken interviewer, with your real devices, speech service and models.')}</div>
                        </button>
                        <div className="flex justify-end"><button type="button" className="px-3 py-1.5 text-[13px] text-text-secondary" onClick={onClose}>{t('Cancel')}</button></div>
                    </>
                ) : (
                    <>
                        <div className="text-[16px] font-medium">{t('Rehearsal')}</div>
                        <p className="text-[13px] leading-relaxed">{t('A rehearsal calls your real speech-to-text and model services and incurs their cost. It records through your microphone and system audio like a real meeting.')}</p>
                        <p className="text-[13px] leading-relaxed text-text-secondary">{t('Turn the volume up so the interviewer can be heard and captured. Headphones work best: with speakers, the microphone also hears the interviewer.')}</p>
                        {voice === 'missing' && (
                            <p role="alert" className="text-[13px] leading-relaxed text-red-500">{t('This computer has no local voice for the interface language, so the rehearsal cannot start. Install a system voice for this language, or switch the interface language.')}</p>
                        )}
                        <div className="flex justify-end gap-2">
                            <button type="button" className="px-3 py-1.5 text-[13px] text-text-secondary" onClick={onClose}>{t('Cancel')}</button>
                            <button type="button" disabled={voice !== 'ready'} onClick={() => onStart('rehearsal')}
                                className="px-4 py-1.5 rounded-full text-[13px] font-medium border border-border-muted disabled:opacity-40">{t('Start rehearsal')}</button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default PracticeStartDialog;
