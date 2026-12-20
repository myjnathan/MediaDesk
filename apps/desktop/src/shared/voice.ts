export const SPEECH_SPEEDS = {
  standard: {label: "标准", ratio: "1.0", rate: 205},
  slow: {label: "慢速", ratio: "0.83", rate: 170},
} as const;

export type SpeechSpeed = keyof typeof SPEECH_SPEEDS;

export const AUTHORIZED_VOICE = "Tingting";
export const AUTHORIZED_VOICE_LABEL = "系统中文（婷婷）";

export function isSpeechSpeed(value: unknown): value is SpeechSpeed {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SPEECH_SPEEDS, value);
}
