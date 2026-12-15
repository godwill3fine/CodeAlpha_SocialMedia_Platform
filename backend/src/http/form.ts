import { AppError, validationFailed } from '../errors.js';

/**
 * Run two validations and report every field problem in one 422, so a form with
 * a blank text and a bad photo shows both messages at once. Anything that is not
 * a field-level validation error is rethrown unchanged.
 */
export async function checkTogether<A, B>(
  first: () => A | Promise<A>,
  second: () => B | Promise<B>,
): Promise<[A, B]> {
  const problems: Record<string, string> = {};

  const run = async <T>(check: () => T | Promise<T>): Promise<T | undefined> => {
    try {
      return await check();
    } catch (error) {
      if (error instanceof AppError && error.fields) {
        Object.assign(problems, error.fields);
        return undefined;
      }
      throw error;
    }
  };

  const a = await run(first);
  const b = await run(second);
  if (Object.keys(problems).length > 0) throw validationFailed(problems);
  return [a as A, b as B];
}