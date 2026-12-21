/** The user fields every auth endpoint returns, so login, register and refresh all match. */
export class AuthUserDto {
  id: number;
  email: string;
  name: string;
  surname: string;
  createdAt: Date;
}

export class AuthResponseDto {
  /** Short-lived JWT, sent as `Authorization: Bearer <accessToken>`. */
  accessToken: string;
  /** Long-lived opaque token, only used to get a new access token from POST /auth/refresh. */
  refreshToken: string;
  user: AuthUserDto;
}
