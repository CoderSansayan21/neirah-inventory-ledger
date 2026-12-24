import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'x-request-id';

export interface ApiRequest {
  header(name: string): string | undefined;
  method: string;
  originalUrl: string;
  requestId?: string;
}

export interface ApiResponse {
  setHeader(name: string, value: string): void;
  statusCode: number;
}

export interface RequestWithId extends ApiRequest {
  requestId: string;
}

export class RequestContextMiddleware {
  use(request: ApiRequest, response: ApiResponse, next: () => void): void {
    const requestId = request.header(REQUEST_ID_HEADER) || randomUUID();
    request.requestId = requestId;
    response.setHeader(REQUEST_ID_HEADER, requestId);
    next();
  }
}
