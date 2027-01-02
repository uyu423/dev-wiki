// The only errors that leave the server. Anything else becomes `internal`.
import type { ErrorBody, ErrorCode, ErrorDetails } from './api.ts';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  not_logged_in: 401,
  access_denied: 403,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  unsupported_type: 415,
  too_many_requests: 429,
  conflict: 409,
  image_exists: 409,
  nothing_changed: 409,
  pull_exists: 409,
  pull_changed: 409,
  pull_closed: 409,
  not_publishable: 409,
  checks_not_passed: 409,
  not_mergeable: 409,
  job_exists: 409,
  path_not_allowed: 422,
  image_invalid: 422,
  check_failed: 422,
  // Not 502 or 504: a proxy may replace those with a page of its own.
  github_unavailable: 503,
  github_timeout: 503,
  github_rate_limited: 503,
  github_forbidden: 503,
  github_rejected: 503,
  busy: 503,
  ai_off: 503,
  internal: 500,
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details: ErrorDetails;

  constructor(code: ErrorCode, details: ErrorDetails = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return STATUS[this.code];
  }

  get body(): ErrorBody {
    return { error: { code: this.code, ...this.details } };
  }
}
