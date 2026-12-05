const submittedSurveyStages = [
  'SURVEY_COMPLETED',
  'DOCUMENTS_VERIFIED',
  'MATERIAL_DISPATCHED',
  'INSTALLATION_IN_PROGRESS',
  'INSTALLED',
];

// Match crm_site_survey_is_done in the migration. Opening a form is not submission.
export function isSiteSurveyDone(survey: { status: string; additionalNotes: string | null }): boolean {
  if (survey.status === 'CANCELLED') {
    return false;
  }
  if (survey.status === 'COMPLETED') {
    return true;
  }
  if (!survey.additionalNotes) {
    return false;
  }
  try {
    const notes: unknown = JSON.parse(survey.additionalNotes);
    if (!notes || typeof notes !== 'object' || !('timelineStep' in notes)) {
      return false;
    }
    if (typeof notes.timelineStep !== 'string') {
      return false;
    }
    return submittedSurveyStages.includes(notes.timelineStep);
  } catch {
    return false;
  }
}
