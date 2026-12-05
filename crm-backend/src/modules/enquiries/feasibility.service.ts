import { ForbiddenError, NotFoundError } from '../../errors/app-error.js';
import type { FeasibilityRepository } from './feasibility.repository.js';
import type { FeasibilityInput } from './feasibility.schema.js';

export class FeasibilityService {
  constructor(private repository: FeasibilityRepository) {}

  async update(id: string, input: FeasibilityInput, user: { id: string; role: string | null }) {
    const enquiry = await this.repository.findEnquiry(id);
    if (!enquiry) throw new NotFoundError('Enquiry not found');
    const canViewAll = ['admin', 'manager', 'executive', 'branch manager'].includes((user.role || '').toLowerCase());
    if (!canViewAll && enquiry.assignedToUserId !== user.id) {
      throw new ForbiddenError('Access denied');
    }
    return this.repository.update(id, input);
  }
}
