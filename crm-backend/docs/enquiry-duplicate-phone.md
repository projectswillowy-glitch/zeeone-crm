# Duplicate phone alert

The add-enquiry form checks the primary phone automatically after a 350 ms pause
in typing (10–15 characters). `POST /api/v1/enquiries/check-phone` accepts
`{ "phone": "9876543210" }` for authenticated users and returns
HTTP 200 with the following data:

```json
{
  "success": true,
  "data": {
    "exists": true,
    "duplicate": { "id": "existing-enquiry", "customerName": "Existing Customer", "assignedToName": "Assigned Employee" }
  }
}
```

For a new number, `exists` is false and `duplicate` is null. An unassigned
enquiry has a null `assignedToName` in the response.
When legacy duplicates exist, the earliest created enquiry is returned (ID
breaks ties). The check exposes only the enquiry ID, customer name, and assignee
name. The customer name links to `/enquiries/:id` in a new tab, preserving
the form. Existing enquiry access permissions still apply to the detail page.
Invalid phone lengths return 400 and unauthenticated requests return 401.
The form displays `number already exists as "Customer Name"` below the phone
field and disables Save until the number is changed. Stale
responses are ignored when the number changes or the form closes. If checking
fails, the form explains that the save-time check will still run.

When adding an enquiry with `POST /api/v1/enquiries`, the server checks the
primary phone against existing enquiries across all branches before saving.
The submitted phone is trimmed before comparison and storage.

An existing phone returns HTTP 409 using the existing error envelope:

```json
{
  "success": false,
  "error": {
    "code": "CONFLICT",
    "message": "An enquiry with this phone number already exists"
  }
}
```

The enquiry form displays this message as an error alert and remains open with
the entered values. New numbers retain the existing HTTP 201 response.

This is a save-time alert, not a database uniqueness constraint. It compares
primary phone strings, ignoring outer whitespace; country-code and punctuation
variants are not treated as equivalent. Existing records, edits, alternate
contacts, and Meta lead imports are unchanged.

Regression coverage: `src/modules/enquiries/enquiry-mutations.test.ts` uses
Fastify injection with a mocked database to verify duplicate rejection across
branches, trimming, and successful creation for a new number.
