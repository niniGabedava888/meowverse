import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './core/database/database.module';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/guards/jwt-auth.guard';
import { UsersModule } from './users/users.module';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CatModule } from './cat/cat.module';
import { SitterProfileModule } from './sitter-profile/sitter-profile.module';
import { StorageModule } from './core/storage/storage.module';
import { UploadsModule } from './uploads/uploads.module';
import { SittingRequestModule } from './sitting-request/sitting-request.module';
import { ApplicationModule } from './application/application.module';
import { NotificationModule } from './notification/notification.module';
import { envValidationSchema } from './core/config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envValidationSchema }),
    // App-wide rate limit per IP; the auth endpoints set a stricter one. Off in e2e tests, which
    // register many users in a few seconds from the same address.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 120 }],
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
    AuthModule,
    DatabaseModule,
    UsersModule,
    CatModule,
    SitterProfileModule,
    StorageModule,
    UploadsModule,
    SittingRequestModule,
    ApplicationModule,
    NotificationModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
