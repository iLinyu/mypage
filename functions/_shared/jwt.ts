// 会话签发与校验：access_token 直接放进 HS256 签名的 JWT（httpOnly cookie），无 KV/数据库。
// cookie 即 bearer token —— 完整性靠 HMAC 签名保证，泄露面靠 HttpOnly + Secure + 短有效期收窄。

import { SignJWT, jwtVerify } from 'jose';

export interface Session {
  login: string;
  /** GitHub 用户数字 id，用于构造 noreply 提交邮箱 */
  uid: number;
  token: string;
}

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSession(session: Session, secret: string): Promise<string> {
  return new SignJWT({ token: session.token, uid: session.uid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.login)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(key(secret));
}

export async function verifySession(
  jwt: string,
  secret: string,
): Promise<Session | null> {
  try {
    const { payload } = await jwtVerify(jwt, key(secret), { algorithms: ['HS256'] });
    const token = payload.token;
    const uid = payload.uid;
    if (typeof token !== 'string' || typeof uid !== 'number' || !payload.sub) {
      return null;
    }
    return { login: payload.sub, uid, token };
  } catch {
    return null;
  }
}
