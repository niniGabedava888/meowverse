import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './core/database/database.module';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/guards/jwt-auth.guard';
import { UsersModule } from './users/users.module';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { CatModule } from './cat/cat.module';
import { SitterProfileModule } from './sitter-profile/sitter-profile.module';
import { StorageModule } from './core/storage/storage.module';
import { UploadsModule } from './uploads/uploads.module';
import { envValidationSchema } from './core/config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envValidationSchema }),
    AuthModule,
    DatabaseModule,
    UsersModule,
    JwtModule,
    CatModule,
    SitterProfileModule,
    StorageModule,
    UploadsModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
