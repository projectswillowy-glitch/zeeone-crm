import assert from 'node:assert/strict';
import test from 'node:test';
import { zodResolver } from '@hookform/resolvers/zod';
import { admissionFormSchema, surveyDiscountValue, surveyFieldStep } from '../src/lib/survey-form-validation';

const validSurvey = {
  candidateName: 'Customer', mobileNumber: '9876543210',
  address: 'Customer site address', courseId: 'capacity-1',
};

test('saved decimal strings, including zero, load as valid numeric form values', () => {
  for (const value of ['0', '125.5000', 0, 25, null, undefined]) {
    const discount = surveyDiscountValue(value);
    const result = admissionFormSchema.safeParse({ ...validSurvey, agentCommission: discount });
    assert.equal(result.success, true, String(value));
    if (result.success) assert.equal(typeof result.data.agentCommission, 'number');
  }
});

test('invalid and negative discounts show a useful validation message', () => {
  for (const value of ['invalid', '-5', 'Infinity']) {
    const result = admissionFormSchema.safeParse({ ...validSurvey, agentCommission: surveyDiscountValue(value) });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(result.error.issues[0].path[0], 'agentCommission');
      assert.match(result.error.issues[0].message, /discount/i);
      assert.equal(surveyFieldStep('agentCommission'), 2);
    }
  }
});

test('the form resolver reports all missing required fields and their steps', async () => {
  const result = await zodResolver(admissionFormSchema)(
    { ...validSurvey, candidateName: '', mobileNumber: '', address: '', courseId: '' },
    {}, { fields: {}, shouldUseNativeValidation: false },
  );
  assert.deepEqual(Object.keys(result.errors), ['candidateName', 'mobileNumber', 'address', 'courseId']);
  assert.equal(result.errors.candidateName?.message, 'Customer name is required');
  for (const field of ['candidateName', 'mobileNumber', 'address']) assert.equal(surveyFieldStep(field), 0);
  assert.equal(surveyFieldStep('courseId'), 2);
  assert.equal(surveyFieldStep('assignedToUserId'), 3);
});

test('whitespace-only required fields cannot be saved', () => {
  for (const field of ['candidateName', 'address', 'courseId']) {
    const result = admissionFormSchema.safeParse({ ...validSurvey, [field]: '     ' });
    assert.equal(result.success, false, field);
  }
});
