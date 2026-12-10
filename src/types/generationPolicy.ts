export interface GenerationPolicy {
    backupModel?: string;
    /** Gateway backups send images unless this names the backup's exact image binding. */
    backupImageSupportDisabledFor?: string;
    interviewFirstTokenSeconds: number;
    interviewTotalSeconds: number;
    writtenTotalSeconds: number;
}

export const DEFAULT_GENERATION_POLICY: GenerationPolicy = {
    interviewFirstTokenSeconds: 10,
    interviewTotalSeconds: 60,
    writtenTotalSeconds: 180,
};

export function validateGenerationPolicy(value: GenerationPolicy): GenerationPolicy {
    for (const seconds of [value.interviewFirstTokenSeconds, value.interviewTotalSeconds, value.writtenTotalSeconds]) {
        if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(seconds * 1000 + Date.now())) throw new Error('Generation timeouts must be positive finite seconds.');
    }
    if (value.interviewTotalSeconds < value.interviewFirstTokenSeconds) throw new Error('Interview total timeout must not be shorter than the first-token timeout.');
    if (value.backupModel !== undefined && (typeof value.backupModel !== 'string' || !value.backupModel)) throw new Error('Invalid backup model.');
    if (value.backupImageSupportDisabledFor !== undefined && typeof value.backupImageSupportDisabledFor !== 'string') throw new Error('Invalid backup image setting.');
    // The retired backupImageSupportConfirmedFor of an older save is dropped, so the backup sends images.
    const { backupImageSupportConfirmedFor: _retired, ...policy } = value as GenerationPolicy & { backupImageSupportConfirmedFor?: unknown };
    return policy;
}
