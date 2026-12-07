import { ApiTags } from '@nestjs/swagger';
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';

import { ApiRoot } from './common/docs/api-root.decorator.js';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiRoot()
  getHello(): string {
    return this.appService.getHello();
  }
}
