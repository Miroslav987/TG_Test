import { GrammyError } from "grammy";

/** Человек заблокировал бота или удалил аккаунт: писать ему бесполезно. */
export function isBlockedError(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code === 403;
}

export function isNotModifiedError(error: unknown): boolean {
  return error instanceof GrammyError && error.description.includes("message is not modified");
}
