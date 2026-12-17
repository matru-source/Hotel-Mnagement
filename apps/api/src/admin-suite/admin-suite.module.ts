import { Module } from '@nestjs/common';
import { AdminSuiteController } from './admin-suite.controller';
import { AdminSuiteService } from './admin-suite.service';

@Module({
  controllers: [AdminSuiteController],
  providers: [AdminSuiteService],
  exports: [AdminSuiteService],
})
export class AdminSuiteModule {}
