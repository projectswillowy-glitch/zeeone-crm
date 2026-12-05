import { z } from 'zod';
import { AdmissionGender } from '../types/admission';

export function surveyDiscountValue(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

export function surveyFieldStep(field: string): number {
  if (['courseId', 'agentName', 'agentCommission'].includes(field)) return 2;
  if (field === 'assignedToUserId') return 3;
  return 0;
}

// Comprehensive validation schema using Zod
export const admissionFormSchema = z.object({
  // Customer Details (Step 1)
  candidateName: z
    .string()
    .trim()
    .min(1, "Customer name is required")
    .max(100, "Name must be less than 100 characters"),
  mobileNumber: z
    .string()
    .trim()
    .min(10, "Mobile number must be at least 10 digits")
    .max(15, "Mobile number must be less than 15 digits")
    .regex(/^[+]?[\d\s-()]+$/, "Please enter a valid mobile number"),
  email: z
    .string()
    .email("Please enter a valid email address")
    .optional()
    .or(z.literal("")),
  gender: z
    .nativeEnum(AdmissionGender, {
      errorMap: () => ({ message: "Please select a gender" }),
    })
    .optional(),
  agentName: z.string().optional(),
  agentCommission: z.number({ invalid_type_error: "Enter a valid agent discount" })
    .finite("Enter a valid agent discount")
    .min(0, "Agent discount cannot be negative").optional(),
  assignedToUserId: z.string().optional(),
  dateOfBirth: z.date().optional(),
  address: z
    .string()
    .trim()
    .min(5, "Address must be at least 5 characters")
    .max(500, "Address must be less than 500 characters"),
  leadSource: z
    .string()
    .optional()
    .or(z.literal("")),
  createdAt: z.date().optional(),

  // Legacy fields kept optional for backward compatibility
  lastQualification: z.string().optional(),
  yearOfPassing: z.number().optional(),
  percentageCGPA: z.string().optional(),
  instituteName: z.string().optional(),
  additionalNotes: z.string().optional(),

  // Capacity Details (Step 3)
  courseId: z.string().trim().min(1, "Please select a required capacity"),
});

export type AdmissionFormValues = z.infer<typeof admissionFormSchema>;
