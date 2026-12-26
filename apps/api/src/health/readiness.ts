import { sqlClient } from '../db';
import { resolveSessionSecret } from '../security/crypto';

export type ReadinessChecker = () => Promise<void>;

const defaultReadinessChecker: ReadinessChecker = async () => {
  resolveSessionSecret();
  await sqlClient`SELECT 1`;
};

let checker: ReadinessChecker = defaultReadinessChecker;

export function setReadinessChecker(next: ReadinessChecker): void {
  checker = next;
}

export function resetReadinessChecker(): void {
  checker = defaultReadinessChecker;
}

export function checkReadiness(): Promise<void> {
  return checker();
}
