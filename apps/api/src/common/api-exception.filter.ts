import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ApiRequest, ApiResponse, REQUEST_ID_HEADER, RequestWithId } from './request-context.middleware';

interface ErrorBody {
  requestId: string;
  code: string;
  message: string;
  details?: unknown;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<ApiRequest>() as RequestWithId;
    const response = context.getResponse<ApiResponse & { status(statusCode: number): { json(body: ErrorBody): void } }>();
    const requestId = request.requestId;
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = this.toErrorBody(exception, requestId, status);

    response.setHeader(REQUEST_ID_HEADER, requestId);
    response.status(status).json(body);
    this.logger.error(
      JSON.stringify({ requestId, method: request.method, path: request.originalUrl, status, code: body.code }),
    );
  }

  private toErrorBody(exception: unknown, requestId: string, status: number): ErrorBody {
    if (!(exception instanceof HttpException)) {
      return { requestId, code: 'INTERNAL_ERROR', message: 'Unexpected internal error.' };
    }

    const exceptionResponse = exception.getResponse();
    if (status === HttpStatus.BAD_REQUEST && typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const response = exceptionResponse as { message?: string | string[] };
      return {
        requestId,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: response.message,
      };
    }

    if (status === HttpStatus.CONFLICT && typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const response = exceptionResponse as { code?: string; message?: string; details?: unknown };
      return {
        requestId,
        code: response.code ?? 'CONFLICT',
        message: response.message ?? 'Request conflicts with current state.',
        details: response.details,
      };
    }

    const code = status === 401
      ? 'UNAUTHENTICATED'
      : status === 403
        ? 'FORBIDDEN'
        : status === 404
          ? 'NOT_FOUND'
          : 'INTERNAL_ERROR';
    const message = typeof exceptionResponse === 'string' ? exceptionResponse : exception.message;
    return { requestId, code, message };
  }
}
