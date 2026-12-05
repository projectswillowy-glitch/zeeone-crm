import type { AdmissionGender, AdmissionStatus } from "@/types/admission";
import type * as ApiModels from '@/types/api-models';

export type GetCurrentUserResponse = { name: string; id: string; email: string; emailVerified: boolean; image: string | null; createdAt: Date; updatedAt: Date; role: string | null; branch: string | null; banned: boolean | null; banReason: string | null; banExpires: Date | null; roleId: string | null; } & { role: string; branch?: string; userRole?: any; };

export type CreateAdmissionResponse = { success: boolean; data: { enquiry: { id: string; email: string | null; candidateName: string; phone: string; } | null; course: { name: string; id: string; }; createdBy: { name: string; id: string; email: string; }; } & { id: string; email: string | null; createdAt: Date; updatedAt: Date; candidateName: string; mobileNumber: string; status: ApiModels.AdmissionStatus; gender: ApiModels.AdmissionGender | null; dateOfBirth: Date | null; address: string; leadSource: string | null; lastQualification: string | null; yearOfPassing: number | null; percentageCGPA: string | null; instituteName: string | null; additionalNotes: string | null; courseId: string; agentName: string | null; agentCommission: number | null; enquiryId: string | null; admissionNumber: string; balance: number; nextDueDate: Date | null; createdByUserId: string; handledByUserId: string | null; }; message: string; };

export type UpdateAdmissionResponse = { success: boolean; data: { enquiry: { id: string; email: string | null; candidateName: string; phone: string; } | null; course: { name: string; id: string; }; createdBy: { name: string; id: string; email: string; }; } & { id: string; email: string | null; createdAt: Date; updatedAt: Date; candidateName: string; mobileNumber: string; status: ApiModels.AdmissionStatus; gender: ApiModels.AdmissionGender | null; dateOfBirth: Date | null; address: string; leadSource: string | null; lastQualification: string | null; yearOfPassing: number | null; percentageCGPA: string | null; instituteName: string | null; additionalNotes: string | null; courseId: string; agentName: string | null; agentCommission: number | null; enquiryId: string | null; admissionNumber: string; balance: number; nextDueDate: Date | null; createdByUserId: string; handledByUserId: string | null; }; message: string; };

export type GetAdmissionsResponse = {
  success: boolean;
  data: {
    admissions: import('@/types/admission').AdmissionListItem[];
    totalCount: number;
    currentPage: number;
    totalPages: number;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
};

export type GetAdmissionByIdResponse = { success: boolean; data: { enquiry: { id: string; email: string | null; candidateName: string; phone: string; source: string | null; } | null; course: { name: string; id: string; duration: string | null; description: string | null; }; createdBy: { name: string; id: string; email: string; }; } & { id: string; email: string | null; createdAt: Date; updatedAt: Date; candidateName: string; mobileNumber: string; status: ApiModels.AdmissionStatus; gender: ApiModels.AdmissionGender | null; dateOfBirth: Date | null; address: string; leadSource: string | null; lastQualification: string | null; yearOfPassing: number | null; percentageCGPA: string | null; instituteName: string | null; additionalNotes: string | null; courseId: string; agentName: string | null; agentCommission: number | null; enquiryId: string | null; admissionNumber: string; balance: number; nextDueDate: Date | null; createdByUserId: string; handledByUserId: string | null; }; };

export type GetAdmissionsByEnquiryResponse = { success: boolean; data: ({ course: { name: string; id: string; }; } & { id: string; email: string | null; createdAt: Date; updatedAt: Date; candidateName: string; mobileNumber: string; status: ApiModels.AdmissionStatus; gender: ApiModels.AdmissionGender | null; dateOfBirth: Date | null; address: string; leadSource: string | null; lastQualification: string | null; yearOfPassing: number | null; percentageCGPA: string | null; instituteName: string | null; additionalNotes: string | null; courseId: string; agentName: string | null; agentCommission: number | null; enquiryId: string | null; admissionNumber: string; balance: number; nextDueDate: Date | null; createdByUserId: string; handledByUserId: string | null; })[]; };

export type GetCoursesForAdmissionResponse = { success: boolean; data: { name: string; id: string; duration: string | null; description: string | null; courseFee: number | null; admissionFee: number | null; semesterFee: number | null; }[]; };
