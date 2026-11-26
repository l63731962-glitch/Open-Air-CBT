// Client-safe product constants.
export const PRICE_NGN = 4500;
export const PRICE_KOBO = PRICE_NGN * 100;
export const PRO_DAYS = 30;
export const FREE_TESTS_PER_DAY = 3;
export const FREE_MAX_QUESTIONS = 10;

export interface Me {
  id: string; email: string; isPro: boolean; expiresAt: string | null; isAdmin: boolean;
  freeTestsLeft: number | null; price: number; freeMaxQuestions: number;
}
