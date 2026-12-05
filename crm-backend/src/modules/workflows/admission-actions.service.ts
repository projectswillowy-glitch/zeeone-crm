import { moneySchema } from '../../shared/utils/money.schemas.js';
import { validateSurveyDocumentReferences } from '../survey-documents/survey-document.service.js';
import { ForbiddenError } from '../../errors/app-error.js';
import { getUserEffectivePermissions } from './support/lib/permissions.js';
import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from './workflow-user.js';
import { z } from "zod";
import { installationProgressSchema, saveInstallationProgress } from "./support/lib/installation-progress.js";
import { AdmissionGender, AdmissionStatus, AdmissionCreateData, } from "./support/types/admission.js";
import { Prisma } from "@prisma/client";
import { calculateBalance, calculateTotalFee } from "./support/lib/fee-utils.js";
import { cacheService } from "./support/lib/cache/cache-service.js";
import { CACHE_KEYS, CACHE_TTL } from "./support/lib/cache/cache-keys.js";
import { invalidateDashboardCache } from "./support/lib/cache/cache-invalidation.js";
import { normalizePagination, validateSortField, validateSortOrder, buildPaginationResult, } from "./support/lib/pagination-utils.js";
export function createAdmissionActionsService(prisma: PrismaClient, currentUser: WorkflowUser) {
    async function getCurrentUser() { return currentUser; }
    function readTimelineStep(notes: string | null): string | null {
        if (!notes) return null;
        try {
            const step = JSON.parse(notes)?.timelineStep;
            return typeof step === 'string' ? step : null;
        } catch {
            return null;
        }
    }
    const agentRoles = ["manager", "admin", "counsellor"];
    const normalizedRole = (role?: string | null) => (role || '').toLowerCase().trim();
    const isManager = (role?: string | null) => ['manager', 'branch manager'].includes(normalizedRole(role));
    const isManagerOrAdmin = (role?: string | null) => normalizedRole(role) === 'admin' || isManager(role);
    function surveyMutationWhere(id: string): Prisma.AdmissionWhereUniqueInput {
        const role = normalizedRole(currentUser.role);
        if (role === 'admin') return { id };
        if (role === 'telecaller') return { id, assignedToUserId: currentUser.id };
        throw new ForbiddenError('Insufficient permissions');
    }
    const isEligibleAssignee = (user: { role?: string | null; userRole?: { permissions: string[] } | null; permissions?: string[] }) =>
        !isManager(user.role) && getUserEffectivePermissions(user).some((permission) => ['*', 'all', 'projects'].includes(permission));

    async function getEligibleAssignee(id: string, branch?: string | null) {
        const assignee = await prisma.user.findUnique({
            where: { id },
            select: { id: true, role: true, branch: true, banned: true, isActive: true, userRole: { select: { permissions: true } } },
        });
        if (!assignee || assignee.isActive === false || assignee.banned || !isEligibleAssignee(assignee) || (branch && assignee.branch !== branch)) {
            throw new Error('Select an active user with Site Surveys & Projects permission');
        }
        return assignee;
    }

    function getVisibilityWhere(user: WorkflowUser): Prisma.AdmissionWhereInput {
        const role = normalizedRole(user.role);
        if (role === 'admin') return {};
        if (isManager(role)) {
            if (!user.branch) return { id: '__no_branch_access__' };
            return {
                OR: [
                    { enquiry: { branchId: user.branch } },
                    { enquiryId: null, createdBy: { branch: user.branch } },
                ],
            };
        }
        return { assignedToUserId: user.id };
    }
    function generateAdmissionNumber(): string {
        const date = new Date();
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        const random = Math.floor(Math.random() * 9999)
            .toString()
            .padStart(4, "0");
        return `ADM-${year}${month}${day}-${random}`;
    }
    const createAdmissionSchema = z.object({
        candidateName: z.string().min(1, "Candidate name is required"),
        mobileNumber: z.string().min(10, "Valid mobile number is required"),
        email: z.string().email().optional().or(z.literal("")),
        gender: z.nativeEnum(AdmissionGender).optional(),
        dateOfBirth: z.coerce.date().optional(),
        address: z.string().min(1, "Address is required"),
        leadSource: z.string().optional(),
        lastQualification: z.string().optional(),
        yearOfPassing: z.number().min(1950).max(new Date().getFullYear()).optional(),
        percentageCGPA: z.string().optional(),
        instituteName: z.string().optional(),
        additionalNotes: z.string().optional(),
        courseId: z.string().min(1, "Course selection is required"),
        assignedToUserId: z.string().min(1, 'An assignee is required'),
        agentName: z.string().optional(),
        agentCommission: moneySchema.refine((value) => value.greaterThanOrEqualTo(0), "Amount is below the minimum").optional(),
        enquiryId: z.string().optional(),
        createdAt: z.coerce.date().optional()
    });
    const updateAdmissionSchema = z.object({
        id: z.string().min(1, "Admission ID is required"),
        candidateName: z.string().optional(),
        mobileNumber: z.string().optional(),
        email: z.string().email().optional().or(z.literal("")),
        gender: z.nativeEnum(AdmissionGender).optional(),
        dateOfBirth: z.coerce.date().optional(),
        address: z.string().optional(),
        agentName: z.string().optional(),
        agentCommission: moneySchema.refine((value) => value.greaterThanOrEqualTo(0), "Amount is below the minimum").optional(),
        leadSource: z.string().optional(),
        lastQualification: z.string().optional(),
        yearOfPassing: z.number().min(1950).max(new Date().getFullYear()).optional(),
        percentageCGPA: z.string().optional(),
        instituteName: z.string().optional(),
        additionalNotes: z.string().optional(),
        courseId: z.string().optional(),
        createdAt: z.coerce.date().optional(),
        status: z.nativeEnum(AdmissionStatus).optional(),
        enquiryId: z.string().optional(),
    });
    const deleteAdmissionSchema = z.object({
        id: z.string().min(1, "Admission ID is required"),
    });
    const getAdmissionsSchema = z.object({
        page: z.number().optional(),
        limit: z.number().optional(),
        search: z.string().optional(),
        sortBy: z.string().optional(),
        sortOrder: z.enum(['asc', 'desc']).optional(),
        status: z.nativeEnum(AdmissionStatus).optional(),
        branchId: z.string().optional(),
        courseId: z.string().optional(),
        dateFrom: z.coerce.date().optional(),
        dateTo: z.coerce.date().optional(),
    });
    const getAdmissionByIdSchema = z.object({
        id: z.string().min(1, "Admission ID is required"),
    });
    const reassignAdmissionSchema = z.object({
        id: z.string().min(1, 'Admission ID is required'),
        assignedToUserId: z.string().min(1, 'An assignee is required'),
    });
    const getAdmissionsByEnquirySchema = z.object({
        enquiryId: z.string().min(1, "Enquiry ID is required"),
    });
    async function createAdmission(input: unknown, logStep?: (step: string, fields?: Record<string, unknown>) => void) {
        logStep?.('input_validation_started');
        const parsedInput = createAdmissionSchema.parse(input ?? {});
        await validateSurveyDocumentReferences(prisma, currentUser.id, parsedInput.additionalNotes);
        logStep?.('input_validation_succeeded', { hasEnquiry: Boolean(parsedInput.enquiryId) });
        try {
            logStep?.('current_user_lookup_started');
            const user = await getCurrentUser();
            logStep?.('current_user_lookup_succeeded', { userId: user.id, role: user.role });
            if (isManager(user.role) && !user.branch) throw new Error('A branch is required to assign site surveys');
            logStep?.('assignee_lookup_started');
            const assignee = await getEligibleAssignee(parsedInput.assignedToUserId, isManager(user.role) ? user.branch : undefined);
            logStep?.('assignee_lookup_succeeded', { assigneeId: assignee.id });
            // Get course details
            logStep?.('course_lookup_started', { courseId: parsedInput.courseId });
            const course = await prisma.course.findUnique({
                where: { id: parsedInput.courseId },
                select: {
                    id: true,
                    name: true,
                    admissionFee: true,
                    courseFee: true,
                    semesterFee: true,
                },
            });
            if (!course) {
                throw new Error("Course not found");
            }
            logStep?.('course_lookup_succeeded', { courseId: course.id });
            // Generate unique admission number
            let admissionNumber: string;
            let attempts = 0;
            const maxAttempts = 10;
            do {
                admissionNumber = generateAdmissionNumber();
                const existing = await prisma.admission.findUnique({
                    where: { admissionNumber },
                });
                if (!existing)
                    break;
                attempts++;
            } while (attempts < maxAttempts);
            if (attempts >= maxAttempts) {
                throw new Error("Could not generate unique admission number");
            }
            logStep?.('admission_number_generated', { attempt: attempts + 1 });
            const eligibleForAgentCommission = user.role && agentRoles.includes(user?.role?.toLocaleLowerCase());
            if (!eligibleForAgentCommission && (parsedInput.agentName || parsedInput.agentCommission)) {
                throw new Error("You don't have permission to add agent details");
            }
            // Prepare data object with conditional fields
            const admissionData: AdmissionCreateData = {
                admissionNumber,
                candidateName: parsedInput.candidateName,
                mobileNumber: parsedInput.mobileNumber,
                email: parsedInput.email || null,
                gender: parsedInput.gender || null,
                dateOfBirth: parsedInput.dateOfBirth || null,
                address: parsedInput.address,
                leadSource: parsedInput.leadSource || null,
                lastQualification: parsedInput.lastQualification || null,
                yearOfPassing: parsedInput.yearOfPassing || null,
                percentageCGPA: parsedInput.percentageCGPA || null,
                instituteName: parsedInput.instituteName || null,
                additionalNotes: parsedInput.additionalNotes || null,
                createdAt: parsedInput.createdAt || new Date(),
                ...(eligibleForAgentCommission ? { agentName: parsedInput.agentName, agentCommission: parsedInput.agentCommission, handledBy: { connect: { id: user.id } } } : {}),
                status: AdmissionStatus.PENDING,
                course: {
                    connect: { id: parsedInput.courseId },
                },
                createdBy: {
                    connect: { id: user.id },
                },
                assignedTo: { connect: { id: assignee.id } },
                balance: calculateTotalFee({ ...course, agentCommission: parsedInput.agentCommission || 0 }),
            };
            // Add enquiryId only if it exists
            if (parsedInput.enquiryId) {
                admissionData.enquiry = { connect: { id: parsedInput.enquiryId } };
            }
            logStep?.('database_insert_started');
            const admission = await prisma.admission.create({
                data: admissionData,
                include: {
                    course: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                    enquiry: {
                        select: {
                            id: true,
                            candidateName: true,
                            phone: true,
                            email: true,
                        },
                    },
                    createdBy: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                        },
                    },
                },
            });
            logStep?.('database_insert_succeeded', { recordId: admission.id });
            logStep?.('dashboard_cache_invalidation_started');
            await invalidateDashboardCache();
            logStep?.('dashboard_cache_invalidation_succeeded');
            return {
                success: true,
                data: admission,
                message: "Admission created successfully",
            };
        }
        catch (error) {
            logStep?.('failed', { error: error instanceof Error ? error.message : String(error) });
            console.error("Error creating admission:", error);
            throw new Error("Failed to create admission");
        }
    }
    const updateInstallationProgressSchema = installationProgressSchema;
    async function updateInstallationProgress(input: unknown) {
        const parsedInput = updateInstallationProgressSchema.parse(input ?? {}), ctx = { user: currentUser, userId: currentUser.id, userRole: currentUser.role, session: { id: currentUser.id, userId: currentUser.id } };
        await prisma.$transaction(async (tx) => {
            await saveInstallationProgress(tx, ctx.user, parsedInput);
        });
        await invalidateDashboardCache();
        return { success: true, message: 'Installation progress updated successfully' };
    }
    async function updateAdmission(input: unknown) {
        const parsedInput = updateAdmissionSchema.parse(input ?? {});
        const where = surveyMutationWhere(parsedInput.id);
        try {
            const user = await getCurrentUser();
            const { id, ...updateData } = parsedInput;
            // Check if admission exists
            const existingAdmission = await prisma.admission.findUnique({
                where,
                include: { course: true },
            });
            if (!existingAdmission) {
                throw new ForbiddenError('Site survey not found or access denied');
            }
            // Build update data
            await validateSurveyDocumentReferences(prisma, user.id, updateData.additionalNotes, existingAdmission.additionalNotes);
            const data: Record<string, unknown> = {};
            // Basic fields
            if (updateData.candidateName)
                data.candidateName = updateData.candidateName;
            if (updateData.mobileNumber)
                data.mobileNumber = updateData.mobileNumber;
            if (updateData.email !== undefined)
                data.email = updateData.email || null;
            if (updateData.gender)
                data.gender = updateData.gender;
            if (updateData.dateOfBirth)
                data.dateOfBirth = updateData.dateOfBirth;
            if (updateData.address)
                data.address = updateData.address;
            if (updateData.leadSource !== undefined)
                data.leadSource = updateData.leadSource || null;
            if (updateData.lastQualification)
                data.lastQualification = updateData.lastQualification;
            if (updateData.yearOfPassing)
                data.yearOfPassing = updateData.yearOfPassing;
            if (updateData.percentageCGPA)
                data.percentageCGPA = updateData.percentageCGPA;
            if (updateData.instituteName)
                data.instituteName = updateData.instituteName;
            if (updateData.additionalNotes !== undefined)
                data.additionalNotes = updateData.additionalNotes || null;
            if (updateData.status)
                data.status = updateData.status;
            if (updateData.createdAt)
                data.createdAt = updateData.createdAt;
            if (updateData.agentName !== undefined) data.agentName = updateData.agentName || null;
            if (updateData.agentCommission !== undefined) data.agentCommission = updateData.agentCommission;
            if (updateData.agentName !== undefined || updateData.agentCommission !== undefined) {
                data.handledBy = { connect: { id: user.id } };
            }
            let balance = existingAdmission.balance;
            if (updateData.agentCommission !== undefined) {
                const balanceBeforeDiscount = new Prisma.Decimal(existingAdmission.balance).plus(existingAdmission.agentCommission ?? 0);
                balance = calculateBalance(balanceBeforeDiscount, updateData.agentCommission);
            }
            // Handle course change
            if (updateData.courseId) {
                data.course = { connect: { id: updateData.courseId } };
            }
            const admission = await prisma.admission.update({
                where,
                data: { ...data, balance },
                include: {
                    course: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                    enquiry: {
                        select: {
                            id: true,
                            candidateName: true,
                            phone: true,
                            email: true,
                        },
                    },
                    createdBy: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                        },
                    },
                },
            });
            await invalidateDashboardCache();
            return {
                success: true,
                data: admission,
                message: "Admission updated successfully",
            };
        }
        catch (error) {
            if (error instanceof ForbiddenError) throw error;
            console.error("Error updating admission:", error);
            throw new Error("Failed to update admission");
        }
    }
    async function deleteAdmission(input: unknown) {
        const parsedInput = deleteAdmissionSchema.parse(input ?? {});
        const where = surveyMutationWhere(parsedInput.id);
        try {
            const { id } = parsedInput;
            // Check if admission exists
            const existingAdmission = await prisma.admission.findUnique({
                where,
            });
            if (!existingAdmission) {
                throw new ForbiddenError('Site survey not found or access denied');
            }
            // Perform soft delete by updating status to CANCELLED
            await prisma.admission.update({
                where,
                data: {
                    status: AdmissionStatus.CANCELLED,
                },
            });
            await invalidateDashboardCache();
            return { success: true, message: "Admission deleted successfully" };
        }
        catch (error) {
            if (error instanceof ForbiddenError) throw error;
            console.error("Error deleting admission:", error);
            throw new Error("Failed to delete admission");
        }
    }
    const ADMISSION_SORT_FIELDS = [
        "createdAt",
        "candidateName",
        "admissionNumber",
        "status",
        "balance",
        "updatedAt",
    ];
    async function getAdmissions(input: unknown) {
        const parsedInput = getAdmissionsSchema.parse(input ?? {});
        try {
            const { search, status, courseId, branchId, dateFrom, dateTo, } = parsedInput;
            const { page, limit, skip } = normalizePagination({
                page: parsedInput.page,
                limit: parsedInput.limit,
            });
            const sortBy = validateSortField(parsedInput.sortBy, ADMISSION_SORT_FIELDS, "createdAt");
            const sortOrder = validateSortOrder(parsedInput.sortOrder, "desc");
            // Build where clause
            const where: Prisma.AdmissionWhereInput = {};
            const user = await getCurrentUser();
            const role = normalizedRole(user.role);
            if (role === 'admin' && branchId) {
                where.OR = [
                    { enquiry: { branchId } },
                    { createdBy: { branch: branchId } },
                ];
            } else if (role !== 'admin') {
                Object.assign(where, getVisibilityWhere(user));
            }
            // Deleted admissions are soft-deleted as CANCELLED. Hide them from
            // the normal list, but keep them available through the Cancelled filter.
            where.status = status ?? { not: AdmissionStatus.CANCELLED };
            // Add search filter
            if (search && search.trim()) {
                const query = search.trim();
                const searchConditions: Prisma.AdmissionWhereInput[] = [
                    { candidateName: { contains: query, mode: "insensitive" } },
                    { mobileNumber: { contains: query, mode: "insensitive" } },
                    { email: { contains: query, mode: "insensitive" } },
                    { admissionNumber: { contains: query, mode: "insensitive" } },
                    { course: { name: { contains: query, mode: "insensitive" } } },
                ];
                if (where.OR) {
                    where.AND = [{ OR: where.OR }, { OR: searchConditions }];
                    delete where.OR;
                }
                else {
                    where.OR = searchConditions;
                }
            }
            // Add other filters
            if (courseId)
                where.courseId = courseId;
            // Add date range filter
            if (dateFrom || dateTo) {
                where.createdAt = {};
                if (dateFrom)
                    where.createdAt.gte = dateFrom;
                if (dateTo)
                    where.createdAt.lte = dateTo;
            }
            const [admissions, totalCount] = await Promise.all([
                prisma.admission.findMany({
                    where,
                    skip,
                    take: limit,
                    orderBy: { [sortBy]: sortOrder },
                    select: {
                        id: true,
                        admissionNumber: true,
                        candidateName: true,
                        mobileNumber: true,
                        email: true,
                        status: true,
                        createdAt: true,
                        assignedToUserId: true,
                        // Read the stage here without sending the notes/document JSON to the list.
                        additionalNotes: true,
                        assignedTo: { select: { id: true, name: true } },
                        course: {
                            select: {
                                id: true,
                                name: true,
                            },
                        },
                    },
                }),
                prisma.admission.count({ where }),
            ]);
            const pagination = buildPaginationResult(totalCount, page, limit);
            const surveySummaries = admissions.map(({ additionalNotes, ...survey }) => ({
                ...survey,
                timelineStep: readTimelineStep(additionalNotes),
            }));
            return {
                success: true,
                data: {
                    admissions: surveySummaries,
                    totalCount,
                    currentPage: page,
                    totalPages: pagination.totalPages,
                    pagination: {
                        page: pagination.page,
                        limit: pagination.limit,
                        total: pagination.total,
                        totalPages: pagination.totalPages,
                    },
                },
            };
        }
        catch (error) {
            console.error("Error fetching admissions:", error);
            throw new Error("Failed to fetch admissions");
        }
    }
    async function getAdmissionById(input: unknown) {
        const parsedInput = getAdmissionByIdSchema.parse(input ?? {});
        try {
            const { id } = parsedInput;
            const admission = await prisma.admission.findFirst({
                where: { AND: [{ id }, getVisibilityWhere(currentUser)] },
                include: {
                    assignedTo: { select: { id: true, name: true } },
                    course: {
                        select: {
                            id: true,
                            name: true,
                            description: true,
                            duration: true,
                        },
                    },
                    enquiry: {
                        select: {
                            id: true,
                            candidateName: true,
                            phone: true,
                            email: true,
                            source: true,
                        },
                    },
                    createdBy: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                        },
                    },
                },
            });
            if (!admission) {
                throw new Error("Admission not found");
            }
            return { success: true, data: admission };
        }
        catch (error) {
            console.error("Error fetching admission:", error);
            throw new Error("Failed to fetch admission");
        }
    }
    async function getAdmissionsByEnquiry(input: unknown) {
        const parsedInput = getAdmissionsByEnquirySchema.parse(input ?? {});
        try {
            const { enquiryId } = parsedInput;
            const admissions = await prisma.admission.findMany({
                where: {
                    AND: [getVisibilityWhere(currentUser)],
                    enquiryId,
                    status: { not: AdmissionStatus.CANCELLED },
                },
                include: {
                    course: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                },
                orderBy: { createdAt: "desc" },
            });
            return { success: true, data: admissions };
        }
        catch (error) {
            console.error("Error fetching admissions by enquiry:", error);
            throw new Error("Failed to fetch admissions");
        }
    }
    const getEnquirySourcesForAdmissionSchema = z.object({}).optional();
    async function getEnquirySourcesForAdmission(input: unknown = undefined) {
        getEnquirySourcesForAdmissionSchema.parse(input ?? {});
        try {
            const enquirySources = await cacheService.getOrSet(CACHE_KEYS.sources, CACHE_TTL.MASTER_DATA, async () => await prisma.enquirySource.findMany());
            return { success: true, data: enquirySources };
        }
        catch (error) {
            console.error("Error fetching enquiry sources:", error);
            throw new Error("Failed to fetch enquiry sources");
        }
    }
    const getCoursesForAdmissionSchema = z.object({}).optional();
    async function getCoursesForAdmission(input: unknown = undefined) {
        getCoursesForAdmissionSchema.parse(input ?? {});
        try {
            const courses = await cacheService.getOrSet(`${CACHE_KEYS.courses}:active`, CACHE_TTL.MASTER_DATA, async () => await prisma.course.findMany({
                where: { isActive: true },
                select: {
                    id: true,
                    name: true,
                    admissionFee: true,
                    semesterFee: true,
                    courseFee: true,
                    description: true,
                    duration: true,
                },
                orderBy: { name: "asc" },
            }));
            return { success: true, data: courses };
        }
        catch (error) {
            console.error("Error fetching courses:", error);
            throw new Error("Failed to fetch courses");
        }
    }
    async function getSurveyAssignees() {
        const role = normalizedRole(currentUser.role);
        const branch = isManager(role) ? currentUser.branch : undefined;
        if (isManager(role) && !branch) return { success: true, data: [] };
        const users = await prisma.user.findMany({
            where: { isActive: true, OR: [{ banned: false }, { banned: null }], ...(branch ? { branch } : {}) },
            select: { id: true, name: true, role: true, branch: true, userRole: { select: { permissions: true } } },
            orderBy: { name: 'asc' },
        });
        return {
            success: true,
            data: users
                .filter((user) => isEligibleAssignee(user))
                .map(({ id, name, role, branch }) => ({ id, name, role, branch })),
        };
    }

    async function reassignAdmission(input: unknown) {
        if (!isManagerOrAdmin(currentUser.role)) throw new ForbiddenError('Only managers and administrators can reassign surveys');
        if (isManager(currentUser.role) && !currentUser.branch) throw new ForbiddenError('A branch is required to reassign surveys');
        const { id, assignedToUserId } = reassignAdmissionSchema.parse(input ?? {});
        const existing = await prisma.admission.findFirst({ where: { AND: [{ id }, getVisibilityWhere(currentUser)] } });
        if (!existing) throw new Error('Survey not found');
        const assignee = await getEligibleAssignee(assignedToUserId, isManager(currentUser.role) ? currentUser.branch : undefined);
        await prisma.admission.update({ where: { id }, data: { assignedTo: { connect: { id: assignee.id } } } });
        await invalidateDashboardCache();
        return { success: true, message: 'Survey assignee updated successfully' };
    }

    return { getCurrentUser, createAdmission, updateInstallationProgress, updateAdmission, deleteAdmission, getAdmissions, getAdmissionById, getAdmissionsByEnquiry, getSurveyAssignees, reassignAdmission, getEnquirySourcesForAdmission, getCoursesForAdmission };
}
