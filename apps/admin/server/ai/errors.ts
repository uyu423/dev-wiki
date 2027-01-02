// Why an answer of the model did not come or cannot be used. The messages are fixed: nothing of a prompt, an answer or
// the address of the model gets into them, so they may be logged and shown.

export const AI_ERRORS = {
  config: 'AI 기능이 설정되지 않았습니다',
  input: '보낼 수 없는 내용입니다',
  busy: '기다리는 요청이 많습니다. 잠시 뒤에 다시 하세요',
  unreachable: '모델에 연결하지 못했습니다',
  refused: '모델이 요청을 거절했습니다',
  'first-text-timeout': '모델이 답을 시작하지 않습니다',
  timeout: '답이 끝나지 않아 멈췄습니다',
  interrupted: '답이 중간에 끊겼습니다',
  'too-long': '답이 정해 둔 길이를 넘었습니다',
  empty: '모델이 빈 답을 보냈습니다',
  'bad-answer': '모델의 답이 정해진 형식이 아닙니다',
  cancelled: '취소했습니다',
} as const;

export type AiErrorCode = keyof typeof AI_ERRORS;

export class AiError extends Error {
  override readonly name = 'AiError';
  readonly code: AiErrorCode;
  /** The HTTP status of the model, when it sent one */
  readonly status: number | undefined;

  /** `detail` says what the person can correct. It must not quote the post or the model. */
  constructor(code: AiErrorCode, detail?: string, status?: number) {
    super(detail ?? AI_ERRORS[code]);
    this.code = code;
    this.status = status;
  }
}
