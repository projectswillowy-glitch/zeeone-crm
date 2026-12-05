import assert from 'node:assert/strict';
import test from 'node:test';
import { discardPendingDocuments, removePendingDocument, selectPendingDocument, uploadSurveyDocumentDrafts, type PendingSurveyDocuments } from '../src/lib/survey-document-drafts';

test('selection provides a local blob preview and cancel discards it without uploading', async () => {
  const pending: PendingSurveyDocuments = {};
  const file = new File(['image'], 'site.jpg', { type: 'image/jpeg' });
  const preview = selectPendingDocument(pending, 'photo', file);
  assert.ok(preview.startsWith('blob:'));
  assert.equal(await (await fetch(preview)).text(), 'image');
  assert.equal(pending.photo.file, file);
  discardPendingDocuments(pending);
  assert.deepEqual(pending, {});
  await assert.rejects(fetch(preview));
});

test('replacing or removing a selected file releases its previous preview', async () => {
  const pending: PendingSurveyDocuments = {};
  const first = selectPendingDocument(pending, 'photo', new File(['first'], 'first.jpg'));
  const second = selectPendingDocument(pending, 'photo', new File(['second'], 'second.jpg'));
  await assert.rejects(fetch(first));
  assert.equal(await (await fetch(second)).text(), 'second');
  removePendingDocument(pending, 'photo');
  await assert.rejects(fetch(second));
  assert.deepEqual(pending, {});
});

test('save uploads pending files, retains saved links and never serializes blob previews', async () => {
  const pending: PendingSurveyDocuments = {};
  const file = new File(['image'], 'site.jpg');
  const preview = selectPendingDocument(pending, 'photo', file);
  const documents = { photo: preview, idProof: '/api/v1/survey-documents/existing' };
  let uploads = 0;
  try {
    const saved = await uploadSurveyDocumentDrafts(documents, pending, async uploaded => {
      uploads++;
      assert.equal(uploaded, file);
      return '/api/v1/survey-documents/new-photo';
    });
    assert.equal(uploads, 1);
    assert.deepEqual(saved, { photo: '/api/v1/survey-documents/new-photo', idProof: documents.idProof });
    assert.equal(documents.photo, preview);
    assert.ok(!JSON.stringify(saved).includes('blob:'));
  } finally { discardPendingDocuments(pending); }
});

test('retry after a save failure reuses completed uploads and keeps pending previews', async () => {
  const pending: PendingSurveyDocuments = {};
  const first = selectPendingDocument(pending, 'photo', new File(['first'], 'first.jpg'));
  const second = selectPendingDocument(pending, 'idProof', new File(['second'], 'second.jpg'));
  const documents = { photo: first, idProof: second };
  const uploaded: string[] = [];
  try {
    await assert.rejects(uploadSurveyDocumentDrafts(documents, pending, async file => {
      uploaded.push(file.name);
      if (file.name === 'second.jpg') throw new Error('Network unavailable');
      return '/api/v1/survey-documents/first';
    }), /Network unavailable/);
    assert.equal(await (await fetch(second)).text(), 'second');
    const saved = await uploadSurveyDocumentDrafts(documents, pending, async file => {
      uploaded.push(file.name);
      return '/api/v1/survey-documents/second';
    });
    assert.deepEqual(uploaded, ['first.jpg', 'second.jpg', 'second.jpg']);
    assert.deepEqual(saved, { photo: '/api/v1/survey-documents/first', idProof: '/api/v1/survey-documents/second' });
  } finally { discardPendingDocuments(pending); }
});

test('saving existing documents does not upload anything', async () => {
  const documents = { photo: '/api/v1/survey-documents/existing' };
  assert.deepEqual(await uploadSurveyDocumentDrafts(documents, {}, async () => {
    throw new Error('Existing documents should not upload again');
  }), documents);
});
