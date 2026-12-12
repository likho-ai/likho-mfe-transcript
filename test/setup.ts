// jest-dom's matchers, registered here rather than through '@testing-library/jest-dom/vitest': that
// entry imports vitest itself, which it cannot find when the packages live in a shared store.
import * as matchers from '@testing-library/jest-dom/matchers';
import type {} from '@testing-library/jest-dom/vitest';
import { expect } from 'vitest';

expect.extend(matchers);
