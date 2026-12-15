import { Controller, Get } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';
import { DatabaseService } from './core/database/database.service';

@Public()
@Controller()
export class AppController {
  constructor(private readonly databaseService: DatabaseService) {}

  /** Liveness + DB check, for deploy health probes and the e2e smoke test. */
  @Get('health')
  async health() {
    await this.databaseService.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}
