import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** The cheapest possible query: proves the database accepts a connection and answers. */
@Injectable()
export class ReadinessRepository {
  constructor(private readonly prisma: PrismaService) {}

  async check(): Promise<void> {
    await this.prisma.$queryRaw`select 1`;
  }
}
