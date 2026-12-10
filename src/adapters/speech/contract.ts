export interface VoiceInput {
  fileId: string;
  durationSeconds?: number | undefined;
  mimeType?: string | undefined;
}

export interface Transcription {
  text: string;
  confidence: number;
  provider: string;
  latencyMs: number;
  costIdr: number;
}

export interface SpeechTranscriber {
  transcribe(input: VoiceInput): Promise<Transcription>;
}
