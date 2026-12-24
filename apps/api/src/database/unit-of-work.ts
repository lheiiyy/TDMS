import { AsyncLocalStorage } from 'node:async_hooks';
import {
  applyDecorators,
  Injectable,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { PrismaService } from './prisma.service.js';
import type { Transaction } from './transaction.js';

const current = new AsyncLocalStorage<{ tx: Transaction }>();

/**
 * One database transaction per request (ARCHITECTURE §8, FS-09). Business writes, the audit row and
 * the history rows all use the same `tx`, so they commit or roll back together. Any thrown error
 * rolls everything back and is rethrown unchanged for the all-exceptions filter.
 */
@Injectable()
export class UnitOfWork {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs `fn` in a new transaction. A nested call joins the open one instead of starting another. */
  run<T>(fn: (tx: Transaction) => Promise<T>, options?: { timeoutMs?: number }): Promise<T> {
    const open = current.getStore();
    if (open) return fn(open.tx);
    const timeout = options?.timeoutMs;
    return this.prisma.$transaction(
      (tx) => current.run({ tx }, () => fn(tx)),
      timeout === undefined ? undefined : { timeout, maxWait: 5_000 },
    );
  }

  /** The transaction of the request being served; throws outside one (no silent root-client writes). */
  static current(): Transaction {
    const store = current.getStore();
    if (!store) throw new Error('No open unit of work: use @Transactional() or UnitOfWork.run().');
    return store.tx;
  }
}

/** Opens the unit of work around a handler; a failure inside it rolls the transaction back. */
@Injectable()
export class UnitOfWorkInterceptor implements NestInterceptor {
  constructor(private readonly uow: UnitOfWork) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(this.uow.run(() => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}

/** Marks a route or controller whose whole handler runs in one transaction. */
export const Transactional = (): MethodDecorator & ClassDecorator =>
  applyDecorators(UseInterceptors(UnitOfWorkInterceptor));
