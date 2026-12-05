// SPDX-License-Identifier: GPL-3.0-or-later
import React from 'react';
import type { BloodlineState } from '../engines/corePlatformEngine';
import type { GraphDispatchPayload } from '../engines/graphStudioEngine';
import type { LabVaultFile } from '../engines/labFileVault';
import type { WorkbookImportPayload } from '../engines/pipelineRegistryEngine';
import type { ExternalWorkbenchPlotPayload } from './MdiSubWindowHost';
import { UnifiedWorkbookStudio } from './UnifiedWorkbookStudio';

interface SpreadsheetViewProps {
  windowInstanceId?: string;
  initialPreset?: 'demo' | 'blank';
  bloodlineState?: BloodlineState | null;
  onPlotInWorkbench?: (payload: ExternalWorkbenchPlotPayload) => void;
  onPlotInGraphStudio?: (payload: GraphDispatchPayload) => void;
  externalTableImport?: WorkbookImportPayload | null;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

export const SpreadsheetView: React.FC<SpreadsheetViewProps> = ({
  windowInstanceId = 'spreadsheet',
  initialPreset = 'demo',
  bloodlineState,
  onPlotInWorkbench,
  onPlotInGraphStudio,
  externalTableImport = null,
  incomingVaultFile = null,
}) => {
  return (
    <UnifiedWorkbookStudio
      windowInstanceId={windowInstanceId}
      initialPreset={initialPreset}
      bloodlineState={bloodlineState}
      onPlotInWorkbench={onPlotInWorkbench}
      onPlotInGraphStudio={onPlotInGraphStudio}
      externalTableImport={externalTableImport}
      incomingVaultFile={incomingVaultFile}
    />
  );
};
