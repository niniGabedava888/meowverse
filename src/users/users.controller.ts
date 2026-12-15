import { Body, Controller, Get, Patch } from '@nestjs/common';
import { UsersService } from './users.service';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UpdateUserDto } from './dto/update-user.dto';

@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}
  @Get('/me')
  async getMe(@CurrentUser() user: { id: number }) {
    return await this.usersService.findUserById(user.id);
  }

  @Patch('/me')
  async updateMe(@CurrentUser() user: { id: number }, @Body() body: UpdateUserDto) {
    return this.usersService.updateUser(user.id, body);
  }
}
