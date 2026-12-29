import { useCallback, useRef, useState } from "react";
import {
  mergeRecognizedJobFields,
  type JobDescriptionExtraction,
  type JobFieldKey,
  type JobFieldValues,
} from "@/lib/jobDescriptionImport";

export interface JobRecognitionNotice {
  appliedFields: JobFieldKey[];
  conflictFields: JobFieldKey[];
  recognized: JobDescriptionExtraction;
}

interface UseJobImageAutoFillOptions {
  values: JobFieldValues;
  applyValues: (values: Partial<JobFieldValues>) => void;
  fields: JobFieldKey[];
}

/**
 * Shared merge/conflict/undo state for applying an image recognition result to
 * job fields. Existing non-empty fields are never overwritten implicitly.
 */
export const useJobImageAutoFill = ({
  values,
  applyValues,
  fields,
}: UseJobImageAutoFillOptions) => {
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const applyValuesRef = useRef(applyValues);
  applyValuesRef.current = applyValues;
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  const [notice, setNotice] = useState<JobRecognitionNotice | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<JobFieldValues | null>(null);

  const handleRecognized = (recognized: JobDescriptionExtraction) => {
    const current = valuesRef.current;
    const merged = mergeRecognizedJobFields(
      current,
      recognized,
      fieldsRef.current,
      "fill-empty"
    );
    if (merged.applied.length > 0) {
      applyValuesRef.current(merged.values);
      setUndoSnapshot({ ...current });
    }
    setNotice({
      appliedFields: merged.applied,
      conflictFields: merged.conflicts,
      recognized,
    });
  };

  const replaceWithRecognized = () => {
    if (!notice) return;
    const current = valuesRef.current;
    const merged = mergeRecognizedJobFields(
      current,
      notice.recognized,
      fieldsRef.current,
      "replace"
    );
    applyValuesRef.current(merged.values);
    setUndoSnapshot((previous) => previous ?? { ...current });
    setNotice({
      appliedFields: merged.applied,
      conflictFields: [],
      recognized: notice.recognized,
    });
  };

  const keepExisting = () => {
    setNotice((previous) => {
      if (!previous) return null;
      return previous.appliedFields.length > 0
        ? { ...previous, conflictFields: [] }
        : null;
    });
  };

  const undo = () => {
    if (!undoSnapshot) return;
    applyValuesRef.current(undoSnapshot);
    setUndoSnapshot(null);
    setNotice(null);
  };

  const clearNoticeOnManualEdit = () => {
    setNotice(null);
    setUndoSnapshot(null);
  };

  const reset = useCallback(() => {
    setNotice(null);
    setUndoSnapshot(null);
  }, []);

  return {
    notice,
    canUndo: undoSnapshot !== null,
    handleRecognized,
    replaceWithRecognized,
    keepExisting,
    undo,
    clearNoticeOnManualEdit,
    reset,
  };
};
