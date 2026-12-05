"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  Eye,
  Edit,
  Trash2,
  MoreVertical,
  GraduationCap,
  RotateCw,
  BookOpen,
  UserCheck,
  UserPlus,
} from "lucide-react";
import {
  getAdmissions,
  getAdmissionById,
  getCoursesForAdmission,
  getEnquirySourcesForAdmission,
  deleteAdmission,
  getSurveyAssignees,
  reassignAdmission,
} from "@/server/actions/admission-actions";
import { fetchEnquiry } from "@/lib/api/enquiry-api";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { AdmissionWithRelations, AdmissionStatus, AdmissionListItem } from "@/types/admission";
import { useDebounce } from "@/hooks/use-debounce";
import { DataTablePagination } from "@/components/ui/data-table-pagination";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { AdmissionMobileCard } from "@/components/admission/admission-mobile-card";

const AdmissionFormDialog = dynamic(
  () => import("@/components/admission-form-dialog").then((mod) => mod.AdmissionFormDialog),
  { ssr: false }
);

import { EnquirySource } from "@/types/api-models";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Enquiry } from "@/types/enquiry";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface SimpleCourse {
  id: string;
  name: string;
  description?: string | null;
  duration?: string | null;
}

export default function AdmissionsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const enquiryId = searchParams.get("enquiryId");

  // Get current user session for role-based access control
  const { data: session } = authClient.useSession();

  // Check if current user is admin
  const isAdmin = session?.user?.role === "admin";
  const canManageSurvey = (admission: AdmissionListItem) => isAdmin ||
    (session?.user?.role === "telecaller" && admission.assignedToUserId === session.user.id);
  const normalizedRole = (session?.user?.role || "").toLowerCase();
  const isManager = normalizedRole === "manager" || normalizedRole === "branch manager";
  const canReassign = isAdmin || isManager;

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState<AdmissionStatus | "ALL">(
    "ALL"
  );
  const [courseFilter, setCourseFilter] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [admissions, setAdmissions] = useState<AdmissionListItem[]>([]);
  const [courses, setCourses] = useState<SimpleCourse[]>([]);
  const [enquirySources, setEnquirySources] = useState<EnquirySource[]>([]);
  const [pagination, setPagination] = useState<{
    page: number;
    limit: number;
    total: number;
    pages: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Reset page to 1 when filters or debounced search change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, courseFilter, pageSize]);

  // Edit dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedAdmission, setSelectedAdmission] =
    useState<AdmissionWithRelations | null>(null);

  // Delete dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [admissionToDelete, setAdmissionToDelete] =
    useState<AdmissionListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [admissionToAssign, setAdmissionToAssign] = useState<AdmissionListItem | null>(null);
  const [surveyAssignees, setSurveyAssignees] = useState<{ id: string; name: string }[]>([]);
  const [assignedToUserId, setAssignedToUserId] = useState("");
  const [isReassigning, setIsReassigning] = useState(false);

  // Enquiry pre-fill state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [enquiryData, setEnquiryData] = useState<Enquiry | null>(null);
  const [isLoadingEnquiry, setIsLoadingEnquiry] = useState(false);

  // Fetch enquiry data when enquiryId is present
  useEffect(() => {
    const fetchEnquiryData = async () => {
      if (!enquiryId) return;

      setIsLoadingEnquiry(true);
      try {
        const result = await fetchEnquiry(enquiryId);
        if (result.success) {
          setEnquiryData(result.data as Enquiry);
          setCreateDialogOpen(true);
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete("enquiryId");
          router.replace(newUrl.pathname, { scroll: false });
        } else {
          toast.error(result.message || "Failed to fetch enquiry data");
        }
      } catch (error) {
        console.error("Error fetching enquiry:", error);
        toast.error(error instanceof Error ? error.message : "Failed to fetch enquiry data");
      } finally {
        setIsLoadingEnquiry(false);
      }
    };

    fetchEnquiryData();
  }, [enquiryId, router]);

  // Fetch initial data
  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const coursesResult = await getCoursesForAdmission();
        if (coursesResult.data?.success) {
          setCourses(coursesResult.data.data || []);
        }

        const enquirySourcesResult = await getEnquirySourcesForAdmission();
        if (enquirySourcesResult.data?.success) {
          setEnquirySources(enquirySourcesResult.data.data || []);
        }
      } catch (error) {
        console.error("Error fetching initial data:", error);
        setCourses([]);
        setEnquirySources([]);
      }
    };

    fetchInitialData();
  }, []);

  // Fetch admissions
  const fetchAdmissionsData = useCallback(async () => {
    setIsLoading(true);
    try {
      const filters: {
        page: number;
        limit: number;
        search?: string;
        status?: AdmissionStatus;
        courseId?: string;
      } = {
        page: currentPage,
        limit: pageSize,
      };

      if (debouncedSearch.trim()) filters.search = debouncedSearch.trim();
      if (statusFilter !== "ALL") filters.status = statusFilter;
      if (courseFilter !== "ALL") filters.courseId = courseFilter;

      const result = await getAdmissions(filters);

      if (result.data?.success) {
        const data = result.data.data;
        setAdmissions(data.admissions || []);
        setPagination({
          page: data.currentPage,
          limit: pageSize,
          total: data.totalCount,
          pages: data.totalPages,
        });
      } else {
        toast.error(result.serverError || "Failed to fetch admissions");
      }
    } catch (error) {
      console.error("Error fetching admissions:", error);
      toast.error("Failed to fetch admissions");
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, pageSize, debouncedSearch, statusFilter, courseFilter]);

  useEffect(() => {
    fetchAdmissionsData();
  }, [fetchAdmissionsData]);

  const refreshAdmissions = useCallback(() => {
    fetchAdmissionsData();
  }, [fetchAdmissionsData]);

  const handleViewAdmission = (admissionId: string) => {
    router.push(`/admissions/${admissionId}`);
  };

  const handleEditAdmission = async (admission: AdmissionListItem) => {
    if (!canManageSurvey(admission)) {
      toast.error("You do not have permission to edit this site survey.");
      return;
    }
    try {
      const result = await getAdmissionById({ id: admission.id });
      if (!result.data?.success) {
        throw new Error("Could not load survey details.");
      }
      setSelectedAdmission(result.data.data as unknown as AdmissionWithRelations);
      setEditDialogOpen(true);
    } catch {
      toast.error("Could not load survey details.");
    }
  };

  const handleDeleteAdmission = (admission: AdmissionListItem) => {
    if (!canManageSurvey(admission)) {
      toast.error("You do not have permission to delete this site survey.");
      return;
    }
    setAdmissionToDelete(admission);
    setDeleteDialogOpen(true);
  };

  const handleOpenReassign = async (admission: AdmissionListItem) => {
    setAdmissionToAssign(admission);
    setAssignedToUserId(admission.assignedToUserId || "");
    const result = await getSurveyAssignees();
    if (result.data?.success) setSurveyAssignees(result.data.data);
    else toast.error(result.serverError || "Could not load eligible staff");
  };

  const handleConfirmReassign = async () => {
    if (!admissionToAssign || !assignedToUserId) return;
    setIsReassigning(true);
    try {
      const result = await reassignAdmission({ id: admissionToAssign.id, assignedToUserId });
      if (result.data?.success) {
        toast.success(result.data.message || "Survey reassigned successfully");
        setAdmissionToAssign(null);
        refreshAdmissions();
      } else {
        toast.error(result.serverError || "Could not reassign survey");
      }
    } catch (error) {
      console.error("Error reassigning survey:", error);
      toast.error("Could not reassign survey");
    } finally {
      setIsReassigning(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!admissionToDelete) return;

    setIsDeleting(true);
    try {
      const result = await deleteAdmission({ id: admissionToDelete.id });

      if (result.data?.success) {
        toast.success(result.data.message || "Admission deleted successfully");
        refreshAdmissions();
        setDeleteDialogOpen(false);
        setAdmissionToDelete(null);
      } else {
        toast.error(result.serverError || "Failed to delete admission");
      }
    } catch (error) {
      console.error("Error deleting admission:", error);
      toast.error("Failed to delete admission");
    } finally {
      setIsDeleting(false);
    }
  };

  const formatDate = (date: string | Date) => {
    return new Date(date).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
  };

  const handleFilterChange = () => {
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setCourseFilter("ALL");
    setCurrentPage(1);
  };

  const handleCreateSuccess = () => {
    refreshAdmissions();
    setCreateDialogOpen(false);
    if (enquiryData) {
      toast.success(
        `Admission created successfully for ${enquiryData.candidateName}! Enquiry status updated to Enrolled.`
      );
    }
    setEnquiryData(null);
  };

  return (
    <PageContainer>
      {/* Header */}
      <PageHeader
        title="Pre-Installation Surveys & Projects"
        description="Manage customer rooftop site surveys, KYC documentation, required solar capacities, and project timeline to installation."
        actions={
          <div className="flex items-center gap-2">
            <Button
              onClick={refreshAdmissions}
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs font-medium"
            >
              <RotateCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <AdmissionFormDialog
              courses={courses}
              enquirySources={enquirySources}
              onSuccess={refreshAdmissions}
            />
          </div>
        }
      />

      {/* Enquiry Banner if prefilled */}
      {enquiryData && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-primary">
          <UserCheck className="h-4 w-4 shrink-0" />
          <span>
            Converting customer enquiry: <strong>{enquiryData.candidateName}</strong> ({enquiryData.phone}) into a pre-installation site survey.
          </span>
        </div>
      )}

      {/* Filters and Search */}
      <div className="flex flex-col sm:flex-row items-center gap-3 rounded-xl border border-border/80 bg-card p-3 shadow-sm">
        <div className="relative w-full sm:flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by customer name, contact number, or survey ID..."
            className="pl-9 h-9 text-xs bg-background"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </div>

        <div className="flex flex-col sm:flex-row w-full sm:w-auto items-center gap-2">
          <Select
            value={courseFilter}
            onValueChange={(value) => {
              setCourseFilter(value);
              handleFilterChange();
            }}
          >
            <SelectTrigger className="w-full sm:w-[170px] h-9 text-xs">
              <SelectValue placeholder="All Capacities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Capacities</SelectItem>
              {courses.map((course) => (
                <SelectItem key={course.id} value={course.id}>
                  {course.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(value: AdmissionStatus | "ALL") => {
              setStatusFilter(value);
              handleFilterChange();
            }}
          >
            <SelectTrigger className="w-full sm:w-[150px] h-9 text-xs">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Status</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="CONFIRMED">Confirmed</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>

          {(search || statusFilter !== "ALL" || courseFilter !== "ALL") && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Pre-Installation Records Table */}
      <Card className="border-border/80 shadow-sm overflow-hidden">
        <CardHeader className="py-3 px-4 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Pre-Installation Records {pagination?.total ? `(${pagination.total})` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading && admissions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent mb-3" />
              <p className="text-xs font-medium text-muted-foreground">Loading records...</p>
            </div>
          ) : admissions.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No pre-installation surveys found"
              description="Record a new pre-installation site survey or adjust your filter query."
              action={
                <AdmissionFormDialog
                  courses={courses}
                  enquirySources={enquirySources}
                  onSuccess={refreshAdmissions}
                />
              }
            />
          ) : (
            <div className="relative">
              {isLoading && (
                <div className="absolute inset-0 bg-background/50 backdrop-blur-[1px] flex items-center justify-center z-10">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                </div>
              )}

              {/* Mobile Card View */}
              <div className="block md:hidden p-3 sm:p-4 space-y-3">
                {admissions.map((admission) => (
                  <AdmissionMobileCard
                    key={admission.id}
                    admission={admission}
                    onView={handleViewAdmission}
                    onEdit={handleEditAdmission}
                    onDelete={() => handleDeleteAdmission(admission)}
                    canManage={canManageSurvey(admission)}
                    onReassign={(adm) => void handleOpenReassign(adm)}
                    formatDate={formatDate}
                  />
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[140px]">Survey ID</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Required Capacity</TableHead>
                    <TableHead className="w-[150px]">Timeline Stage</TableHead>
                    <TableHead className="w-[130px]">Survey Date</TableHead>
                    <TableHead className="w-[60px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {admissions.map((admission) => {
                    let stageLabel = "Survey Recorded";
                    let stageBadgeClass = "bg-muted text-muted-foreground";

                    if (admission.status === "COMPLETED") {
                      stageLabel = "Installed ✓";
                      stageBadgeClass = "bg-emerald-600 text-white font-semibold";
                    } else if (admission.timelineStep === "INSTALLED") {
                      stageLabel = "Installed ✓";
                      stageBadgeClass = "bg-emerald-600 text-white font-semibold";
                    } else if (admission.timelineStep === "INSTALLATION_IN_PROGRESS") {
                      stageLabel = "Installing";
                      stageBadgeClass = "bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-300";
                    } else if (admission.timelineStep === "MATERIAL_DISPATCHED") {
                      stageLabel = "Dispatched";
                      stageBadgeClass = "bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-300";
                    } else if (admission.timelineStep === "DOCUMENTS_VERIFIED") {
                      stageLabel = "Docs Verified";
                      stageBadgeClass = "bg-purple-500/15 text-purple-700 dark:text-purple-400 border border-purple-300";
                    }

                    return (
                      <TableRow
                        key={admission.id}
                        className="hover:bg-muted/40 transition-colors cursor-pointer"
                        onClick={() => handleViewAdmission(admission.id)}
                      >
                        <TableCell className="font-mono text-xs font-semibold text-primary">
                          {admission.admissionNumber}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium text-xs text-foreground">
                              {admission.candidateName}
                            </span>
                            {admission.email && (
                              <span className="text-[11px] text-muted-foreground">
                                {admission.email}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {admission.mobileNumber}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <BookOpen className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="text-xs font-medium text-foreground">
                              {admission.course.name}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge className={`text-[10px] px-2 py-0.5 rounded-full ${stageBadgeClass}`}>
                            {stageLabel}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(admission.createdAt)}
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <span className="sr-only">Open menu</span>
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => handleViewAdmission(admission.id)}
                                className="text-xs"
                              >
                                <Eye className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                View Survey
                              </DropdownMenuItem>
                              {canManageSurvey(admission) && (
                                <DropdownMenuItem
                                  onClick={() => handleEditAdmission(admission)}
                                  className="text-xs"
                                >
                                  <Edit className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                  Edit Survey
                                </DropdownMenuItem>
                              )}
                              {canReassign && (
                                <DropdownMenuItem onClick={() => void handleOpenReassign(admission)} className="text-xs">
                                  <UserPlus className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                  Assign / Reassign Staff
                                </DropdownMenuItem>
                              )}
                              {canManageSurvey(admission) && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => handleDeleteAdmission(admission)}
                                    className="text-xs text-rose-600 focus:text-rose-600 focus:bg-rose-50 dark:focus:bg-rose-950/40"
                                  >
                                    <Trash2 className="mr-2 h-3.5 w-3.5" />
                                    Delete Record
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

              {/* Pagination */}
              {pagination && (
                <div className="p-3 border-t border-border/60 bg-muted/10">
                  <DataTablePagination
                    currentPage={pagination.page}
                    totalPages={pagination.pages || 1}
                    pageSize={pageSize}
                    totalRecords={pagination.total}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                  />
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Dialog for Enquiry Pre-fill */}
      {enquiryData && (
        <AdmissionFormDialog
          mode="create"
          courses={courses}
          enquirySources={enquirySources}
          enquiryData={enquiryData}
          open={createDialogOpen}
          onOpenChange={(open) => {
            setCreateDialogOpen(open);
            if (!open) {
              setEnquiryData(null);
            }
          }}
          onSuccess={handleCreateSuccess}
          trigger={null}
        />
      )}

      {/* Edit Dialog */}
      {selectedAdmission && (
        <AdmissionFormDialog
          mode="edit"
          admission={selectedAdmission}
          courses={courses}
          enquirySources={enquirySources}
          open={editDialogOpen}
          onOpenChange={(open) => {
            setEditDialogOpen(open);
            if (!open) {
              setSelectedAdmission(null);
            }
          }}
          onSuccess={() => {
            refreshAdmissions();
            setEditDialogOpen(false);
            setSelectedAdmission(null);
          }}
          trigger={null}
        />
      )}

      {/* Assignment Dialog */}
      <Dialog open={!!admissionToAssign} onOpenChange={(isOpen) => { if (!isOpen && !isReassigning) setAdmissionToAssign(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Survey</DialogTitle>
            <DialogDescription>
              Choose a staff member with Site Surveys & Projects access for {admissionToAssign?.candidateName}.
            </DialogDescription>
          </DialogHeader>
          <Select value={assignedToUserId} onValueChange={setAssignedToUserId}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select an assignee" />
            </SelectTrigger>
            <SelectContent>
              {surveyAssignees.map((assignee) => (
                <SelectItem key={assignee.id} value={assignee.id}>{assignee.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdmissionToAssign(null)} disabled={isReassigning}>Cancel</Button>
            <Button onClick={handleConfirmReassign} disabled={!assignedToUserId || isReassigning}>
              {isReassigning ? "Saving…" : "Save Assignment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      {deleteDialogOpen && admissionToDelete && (
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Delete Admission Record?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete the
                admission record for{" "}
                <span className="font-semibold text-foreground">
                  {admissionToDelete.candidateName}
                </span>
                .
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting} className="text-xs">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-600 text-xs text-white"
              >
                {isDeleting ? (
                  <>
                    <div className="mr-2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Deleting...
                  </>
                ) : (
                  "Delete Admission"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </PageContainer>
  );
}
