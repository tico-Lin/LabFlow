// SPDX-License-Identifier: GPL-3.0-or-later
import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs';

interface ErrorMonitor {
  pageErrors: string[];
  consoleErrors: string[];
  allowExpectedHttp422Once: boolean;
  assertClean: () => void;
}

function attachErrorMonitor(page: Page): ErrorMonitor {
  const monitor: ErrorMonitor = {
    pageErrors: [],
    consoleErrors: [],
    allowExpectedHttp422Once: false,
    assertClean: () => {
      expect(monitor.pageErrors, `Uncaught pageerrors: ${monitor.pageErrors.join(' | ')}`).toEqual([]);
      expect(
        monitor.consoleErrors,
        `Unexpected console errors: ${monitor.consoleErrors.join(' | ')}`
      ).toEqual([]);
    },
  };

  page.on('pageerror', (err) => {
    monitor.pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (monitor.allowExpectedHttp422Once && text.includes('422')) {
        monitor.allowExpectedHttp422Once = false;
        return;
      }
      monitor.consoleErrors.push(text);
    }
  });

  return monitor;
}

async function resetAppToCleanExperimenterState(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.removeItem('labflow.v5.systemRole');
    localStorage.removeItem('labflow_personal_byok_remember');
    localStorage.removeItem('labflow_personal_byok_keys');
    localStorage.setItem('labflow.i18n.locale', 'en');
  });
  await page.goto('/');
  await page.waitForSelector('[data-testid="home-portal-view"]');
}

test.describe('LabFlow v7.2 Full E2E Verification Suite (1440x900)', () => {
  test('1. Experimenter Flow: Home new experiment -> Page 2 Fe-BTC SciData & Derivation -> Sync -> Page 3 Dual Explorer & Tile 2-Up above fold', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 1a. Create new experiment from Home Portal
    const homeInput = page.locator('[data-testid="home-portal-view"] section input[type="text"]').first();
    await homeInput.fill('Fe-BTC Framework Run #E2E');
    await page.getByTestId('home-new-experiment-btn').click();
    await expect(page.getByTestId('origin-split-workspace')).toBeVisible();

    // 1b. Navigate to Page 2 (Star Map & Linear Derivation) -> query Fe-BTC -> add to derivation chain
    await page.getByTestId('nav-page-derivation').click();
    await expect(page.getByTestId('star-map-derivation-page')).toBeVisible();

    await page.getByTestId('starmap-scidata-import-btn').click();
    await expect(page.getByTestId('starmap-scidata-popover')).toBeVisible();

    await page.getByTestId('starmap-scidata-formula').fill('Fe-BTC');
    await page.getByTestId('starmap-scidata-run-btn').click();
    await expect(page.getByTestId('starmap-scidata-add-btn')).toBeVisible();
    await page.getByTestId('starmap-scidata-add-btn').click();

    await expect(page.getByTestId('linear-derivation-chain')).toContainText(
      /Fe3O\(H2O\)2OH\(BTC\)2|Fe-BTC/i
    );

    // 1c. Sync Clusters to Page 3 Origin Workbench
    await page.getByTestId('sync-clusters-to-explorer-btn').click();
    await expect(page.getByTestId('origin-split-workspace')).toBeVisible();

    // 1d. Verify Left Explorer displays exclusively real workspace files (zero demo accordion)
    await expect(page.getByTestId('explorer-vault-files')).toBeVisible();
    await expect(page.getByTestId('explorer-demo-accordion')).toHaveCount(0);

    // 1e. Focus Workbench + Spreadsheet in Tile 2-Up and verify real file canvas & panes remain above fold (< 880px)
    await page.getByTestId('mdi-tab-spreadsheet').click();
    await page.getByTestId('mdi-tab-workbench').click();
    await page.getByTestId('mdi-layout-tile-split').click();

    await expect(page.getByTestId('mdi-tile-stage')).toBeVisible();
    await expect(page.getByTestId('mdi-window-workbench')).toBeVisible();
    await expect(page.getByTestId('mdi-window-spreadsheet')).toBeVisible();

    const wbEmpty = page.getByTestId('mdi-window-workbench').getByTestId('workbench-empty-stage');
    await expect(wbEmpty).toBeVisible();
    await expect(page.getByTestId('workbench-load-synthetic-btn')).toHaveCount(0);

    // Upload a real in-memory CSV file to verify real-data canvas renders cleanly above fold
    const realCvCsv = Buffer.from(
      'Potential_V,Current_mA\n0.00,0.12\n0.25,0.68\n0.50,1.42\n0.75,0.94\n1.00,0.31\n',
      'utf-8'
    );
    await page
      .getByTestId('mdi-window-workbench')
      .getByTestId('pipeline-real-file-input')
      .setInputFiles([{ name: 'real_cv_scan.csv', mimeType: 'text/csv', buffer: realCvCsv }]);

    const wbCanvas = page.getByTestId('mdi-window-workbench').getByTestId('scientific-canvas');
    const sheetCanvas = page.getByTestId('mdi-window-spreadsheet').getByTestId('scientific-canvas');
    await expect(wbCanvas).toBeVisible();
    await expect(sheetCanvas).toBeVisible();

    const metrics = await page.evaluate(() => {
      const wbEl = document.querySelector('[data-testid="mdi-window-workbench"] [data-testid="scientific-canvas"]');
      const wbPane = document.querySelector('[data-testid="mdi-window-workbench"]');
      const shPane = document.querySelector('[data-testid="mdi-window-spreadsheet"]');
      const wbRect = wbEl ? wbEl.getBoundingClientRect() : null;
      const wbPaneRect = wbPane ? wbPane.getBoundingClientRect() : null;
      const shPaneRect = shPane ? shPane.getBoundingClientRect() : null;
      return {
        scrollY: window.scrollY,
        wbBottom: wbRect ? wbRect.bottom : 9999,
        wbTop: wbRect ? wbRect.top : -1,
        wbPaneLeft: wbPaneRect ? wbPaneRect.left : 0,
        shPaneLeft: shPaneRect ? shPaneRect.left : 0,
        shPaneTop: shPaneRect ? shPaneRect.top : 9999,
      };
    });

    expect(metrics.scrollY).toBe(0);
    expect(metrics.wbTop).toBeGreaterThan(0);
    expect(metrics.wbBottom).toBeLessThan(880);
    expect(metrics.shPaneTop).toBeLessThan(260);
    expect(Math.abs(metrics.shPaneLeft - metrics.wbPaneLeft)).toBeGreaterThan(150);

    monitor.assertClean();
  });

  test('2. i18n 4-Locale Switch (en/zh-TW/zh-CN/ja) & Journal EN Lock SVG Export Integrity', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    const langSelect = page.getByTestId('language-switcher');
    for (const locale of ['zh-TW', 'zh-CN', 'ja', 'en'] as const) {
      await langSelect.selectOption(locale);
      await expect(langSelect).toHaveValue(locale);
    }

    // Switch to Workbench in zh-TW and test Auto i18n <-> EN Journal toggle + SVG Export
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-tab-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    await langSelect.selectOption('zh-TW');
    await expect(page.getByTestId('nav-page-workbench')).toContainText('綜合工作台');

    // Upload a real in-memory CSV file before verifying chart text toggle & SVG export
    const realCvI18nCsv = Buffer.from(
      'Potential_V,Current_mA\n0.00,0.15\n0.20,0.52\n0.40,1.28\n0.60,1.05\n0.80,0.44\n',
      'utf-8'
    );
    await page
      .getByTestId('mdi-window-workbench')
      .getByTestId('pipeline-real-file-input')
      .setInputFiles([{ name: 'real_cv_i18n.csv', mimeType: 'text/csv', buffer: realCvI18nCsv }]);
    await expect(page.getByTestId('mdi-window-workbench').getByTestId('scientific-canvas')).toBeVisible();

    // Toggle Chart Text: Auto i18n -> EN Journal -> Export SVG
    await page.getByTestId('chart-mode-en-journal').click();
    await expect(page.getByTestId('chart-mode-en-journal')).toHaveAttribute('aria-pressed', 'true');

    const [downloadEn] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('chart-export-svg-btn').click(),
    ]);
    const pathEn = await downloadEn.path();
    expect(pathEn).toBeTruthy();
    const svgEn = fs.readFileSync(pathEn!, 'utf-8');
    expect(svgEn).toContain('<svg');
    expect(svgEn).toContain('real_cv_i18n.csv');

    // Toggle back to Auto i18n in zh-TW and verify Export SVG STILL exports valid vector journal metadata
    await page.getByTestId('chart-mode-auto').click();
    await expect(page.getByTestId('chart-mode-auto')).toHaveAttribute('aria-pressed', 'true');

    const [downloadAuto] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('chart-export-svg-btn').click(),
    ]);
    const pathAuto = await downloadAuto.path();
    expect(pathAuto).toBeTruthy();
    const svgAuto = fs.readFileSync(pathAuto!, 'utf-8');
    expect(svgAuto).toContain('<svg');
    expect(svgAuto).toContain('real_cv_i18n.csv');

    monitor.assertClean();
  });

  test('3. Tri-Role Shell: Cloud Hub Vault Distribution -> Experimenter Inheritance -> Advisor PI Ed25519 Lock & Tamper Alert', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 3a. Cloud Hub distributes a shared lab key
    await page.getByTestId('role-dropdown-trigger').click();
    await page.getByTestId('role-switch-cloud-hub').click();
    await expect(page.getByTestId('cloud-hub-shell')).toBeVisible();
    await expect(page.getByTestId('cloud-api-vault-card')).toBeVisible();

    await page.getByTestId('vault-service-select').selectOption('chemspider');
    await page.getByTestId('vault-scope-select').selectOption('lab');
    await page.getByTestId('vault-secret-input').fill('cs-lab-e2e-vault-2027');
    await page.getByTestId('vault-target-select').selectOption('*');
    await page.getByTestId('vault-store-distribute-btn').click();

    await expect(page.getByTestId('vault-entry-lab-chemspider')).toBeVisible();
    await expect(page.getByTestId('vault-entry-lab-chemspider')).toContainText('••••2027');

    // 3b. Switch back to Experimenter and verify org-cloud inheritance in Ecosystem Drawer (via Settings -> Gateways)
    await page.getByTestId('role-dropdown-trigger').click();
    await page.getByTestId('role-switch-experimenter').click();
    await expect(page.getByTestId('home-portal-view')).toBeVisible();

    await page.getByTestId('navbar-settings-btn').click();
    await page.getByTestId('settings-tab-general').click();
    await page.getByTestId('settings-open-gateways-btn').click();
    await page.getByTestId('ecosystem-tab-gateways').click();
    await expect(page.getByTestId('v7-org-sync-banner')).toBeVisible();
    await expect(page.getByTestId('v7-org-unit-id')).toHaveText('openlab-echem-01');
    await page.getByRole('dialog').getByRole('button', { name: /Close|關閉|关闭|閉じる/i }).click();

    // 3c. Switch to Advisor PI: Execute Ed25519 Dual Sign-Off Lock & Tamper Detection
    await page.getByTestId('role-dropdown-trigger').click();
    await page.getByTestId('role-switch-advisor').click();
    await expect(page.getByTestId('advisor-pi-shell')).toBeVisible();

    await page.getByTestId('advisor-approve-lock-btn').click();
    await expect(page.getByRole('status')).toContainText('Ed25519 Dual Sign-Off Locked');

    // Simulate tamper verification (returns expected HTTP 422 SignatureVerificationError)
    monitor.allowExpectedHttp422Once = true;
    await page.getByTestId('advisor-diagnostics-toggle').click();
    await expect(page.getByTestId('advisor-diagnostics-menu')).toBeVisible();
    await page
      .getByTestId('advisor-diagnostics-menu')
      .getByRole('button', { name: /Tamper|竄改|篡改|改ざん/i })
      .click();

    await expect(page.getByRole('alert')).toContainText('SignatureVerificationError');

    // Cleanly reset lock for subsequent runs
    await page.getByTestId('advisor-diagnostics-toggle').click();
    await page
      .getByTestId('advisor-diagnostics-menu')
      .getByRole('button', { name: /Unlock|解除/i })
      .click();
    await expect(page.getByRole('status')).toContainText('Sign-Off Lock Cleared');

    monitor.assertClean();
  });

  test('4. Personal BYOK LocalStorage Remember/Reload/Clear & Live/Fallback SciData Query', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // Open Gateways in Ecosystem Drawer via Settings -> General -> Open Gateways
    await page.getByTestId('navbar-settings-btn').click();
    await page.getByTestId('settings-tab-general').click();
    await page.getByTestId('settings-open-gateways-btn').click();
    await page.getByTestId('ecosystem-tab-gateways').click();

    // Switch to Personal BYOK & remember key in localStorage
    await page.getByTestId('v7-mode-personal-byok').click();
    await expect(page.getByTestId('v7-personal-byok-panel')).toBeVisible();

    await page.getByTestId('v7-remember-personal-keys').check();
    await page.getByTestId('personal-key-chemspider').fill('personal-cs-e2e-8842');

    // Reload page and confirm persistence from localStorage
    await page.reload();
    await page.getByTestId('navbar-settings-btn').click();
    await page.getByTestId('settings-tab-general').click();
    await page.getByTestId('settings-open-gateways-btn').click();
    await page.getByTestId('ecosystem-tab-gateways').click();
    await page.getByTestId('v7-mode-personal-byok').click();

    await expect(page.getByTestId('v7-remember-personal-keys')).toBeChecked();
    await expect(page.getByTestId('personal-key-chemspider')).toHaveValue('personal-cs-e2e-8842');

    // Run Live / Deterministic Fallback SciData Query on Tab 3 (chemistry: aspirin)
    await page.getByTestId('v7-tab-scidata').click();
    await expect(page.getByTestId('v7-live-network-toggle')).toBeChecked();
    const formulaInput = page.locator('[data-testid="ecosystem-connectors-panel"] input[type="text"]').first();
    await formulaInput.fill('aspirin');
    await page
      .locator('[data-testid="ecosystem-connectors-panel"] select')
      .first()
      .selectOption('chemistry');
    await page.getByTestId('v7-scidata-query-btn').click();

    await expect(page.getByTestId('v7-scidata-live-status')).toBeVisible();
    await expect(page.getByTestId('ecosystem-connectors-panel')).toContainText('PubChem');

    // Clear Local Personal Keys & confirm cleanup
    await page.getByTestId('v7-clear-personal-keys').click();
    await expect(page.getByTestId('personal-key-chemspider')).toHaveValue('');
    const storedAfterClear = await page.evaluate(() =>
      localStorage.getItem('labflow_personal_byok_keys')
    );
    expect(storedAfterClear).toBeNull();

    monitor.assertClean();
  });

  test('5. RBAC 403 Vault Security & Confidential Local-Ollama Guardrail Enforcement', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 5a. Experimenter cannot write/distribute into Cloud Hub Credential Vault (HTTP 403)
    const rbacRes = await request.post('/api/v1/credentials/vault', {
      data: {
        role: 'experimenter',
        action: 'upsert',
        serviceId: 'chemspider',
        scope: 'lab',
        secretValue: 'unauthorized-experimenter-key',
      },
    });
    expect(rbacRes.status()).toBe(403);
    const rbacBody = await rbacRes.json();
    expect(rbacBody.title).toBe('RolePermissionError');

    // 5b. Confidential payload forces local-ollama even if external personal-gemini is requested
    const aiRes = await request.post('/api/v1/ai/route', {
      data: {
        prompt: 'Analyze unpublished Mn 2p3/2 XPS binding energy shift (confidential sample).',
        confidential: true,
        requestedMode: 'personal-gemini',
        memberId: 'researcher_01',
      },
    });
    expect(aiRes.ok()).toBe(true);
    const aiBody = await aiRes.json();
    expect(aiBody.decision.resolvedMode).toBe('local-ollama');
    expect(aiBody.decision.blockedExternalCloud).toBe(true);
    expect(aiBody.decision.guardrailAction).toBe('privacy-forced-ollama');

    monitor.assertClean();
  });

  test('6. v8.0 Budget Circuit Breaker & Page 3 Cross-Window Inter-Tool Coupling (Sheet CSV/Plot, Chem Lookup/Mass, Code DSP Overlay)', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 6a. Cloud Hub Budget Circuit Breaker Simulation (85% Soft Alert -> 100% Circuit Breaker -> Reset)
    await page.getByTestId('role-dropdown-trigger').click();
    await page.getByTestId('role-switch-cloud-hub').click();
    await expect(page.getByTestId('cloud-hub-shell')).toBeVisible();

    await page.getByTestId('cloud-simulate-soft-alert-btn').click();
    await expect(page.getByTestId('cloud-budget-circuit-status')).toContainText('80% Soft Alert');

    await page.getByTestId('cloud-simulate-breach-btn').click();
    await expect(page.getByTestId('cloud-budget-circuit-status')).toContainText('100% Circuit Breaker Active');

    const breachApiRes = await request.post('/api/v1/ai/route', {
      data: {
        prompt: 'Analyze XRD peak width under shared lab GCP',
        confidential: false,
        requestedMode: 'shared-lab-gcp',
        memberId: 'researcher_01',
      },
    });
    expect(breachApiRes.ok()).toBe(true);
    const breachBody = await breachApiRes.json();
    expect(breachBody.decision.resolvedMode).toBe('local-ollama');
    expect(breachBody.decision.guardrailAction).toBe('budget-cap-fallback-ollama');

    // Reset budget cleanly
    await page.getByTestId('cloud-reset-budget-btn').click();
    await expect(page.getByTestId('cloud-budget-circuit-status')).toContainText('Budget Healthy');

    // 6b. Switch back to Experimenter Page 3 -> Spreadsheet IEEE CSV export + Plot Column in Workbench
    await page.getByTestId('role-dropdown-trigger').click();
    await page.getByTestId('role-switch-experimenter').click();
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-tab-spreadsheet').click();

    const [csvDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('sheet-export-csv-btn').click(),
    ]);
    const csvPath = await csvDownload.path();
    expect(csvPath).toBeTruthy();
    const csvContent = fs.readFileSync(csvPath!, 'utf-8');
    expect(csvContent).toContain('Col_A,Col_B,Col_C');
    expect(csvContent).toMatch(/\d+\.\d+/);

    await page.getByTestId('sheet-plot-workbench-btn').click();
    await expect(page.getByTestId('mdi-window-graph_studio')).toBeVisible();
    await expect(page.getByTestId('graph-studio-source-badge')).toContainText('Lab_Spectra');

    // 6c. ChemDraw Pro Studio (SMILES -> 2D + 3D MolView, Clean Up) & SciData/Hydrothermal Weighing
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();
    await expect(page.getByTestId('molview-3d-canvas')).toBeVisible();
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₉H₈O₄');
    await expect(page.getByTestId('chem-mw-value')).toContainText('180.16');

    await page.getByTestId('chem-smiles-input').fill('caffeine');
    await page.getByTestId('chem-smiles-parse-btn').click();
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₈H₁₀N₄O₂');
    await page.getByTestId('chem-cleanup-btn').click();

    await page.getByTestId('chem-scidata-query-input').fill('AlCl3');
    await page.getByTestId('chem-scidata-lookup-btn').click();
    await expect(page.getByTestId('chem-ghs-readout')).toContainText('H314');
    await expect(page.getByTestId('chem-lookup-mw')).toContainText('g/mol');
    await expect(page.getByTestId('chem-stoich-workbench')).toHaveCount(0);
    await expect(page.getByTestId('chem-intel-workbench')).toBeVisible();

    // 6d. Code Studio Real DSP Preset & Push Derived Curve Overlay to Independent Graph Studio
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-code_studio').click();
    await page.getByTestId('code-dsp-sg-btn').click();
    await expect(page.getByTestId('code-dsp-summary')).toContainText('RMS=');
    await page.getByTestId('code-push-workbench-btn').click();

    await expect(page.getByTestId('mdi-window-graph_studio')).toBeVisible();
    await expect(page.getByTestId('graph-studio-source-badge')).toContainText('Code Studio');

    monitor.assertClean();
  });

  test('7. v9.0-v9.2 4-Pillar Architecture: Pipelines Batch/Custom, Independent Graph Studio, Workbook Pro Controls & Microscopy 7-bit ASCII TIFF', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-tab-workbench').click();

    // 7a. Analysis Pipelines Real Multi-File Batch Runner -> Open in Workbook + Refine in Graph Studio
    const batchCsv1 = Buffer.from('Time_s,Potential_V\n0,1.50\n30,0.85\n60,0.00\n', 'utf-8');
    const batchCsv2 = Buffer.from('Time_s,Potential_V\n0,1.45\n15,0.78\n30,0.00\n', 'utf-8');
    await page.getByTestId('pipeline-real-file-input').setInputFiles([
      { name: 'batch_1mA.csv', mimeType: 'text/csv', buffer: batchCsv1 },
      { name: 'batch_5mA.csv', mimeType: 'text/csv', buffer: batchCsv2 },
    ]);
    await expect(page.getByTestId('pipeline-batch-panel')).toBeVisible();
    await page.getByTestId('pipeline-run-batch-btn').click();
    await expect(page.getByTestId('pipeline-batch-summary')).toContainText('2 files');

    await page.getByTestId('batch-send-workbook-btn').click();
    await expect(page.getByTestId('mdi-window-spreadsheet')).toBeVisible();
    await expect(page.getByTestId('spreadsheet-notice')).toContainText('Real_Batch_GCD');

    // 7b. Workbook Pro Controls: Origin right-click context menu -> Plot in Graph Studio + Excel formula autocomplete
    await page.getByTestId('origin-cell-Col_A-1').click({ button: 'right' });
    await expect(page.getByTestId('origin-context-menu')).toBeVisible();
    await page.getByTestId('ctx-plot-graph-btn').click();
    await expect(page.getByTestId('mdi-window-graph_studio')).toBeVisible();

    // Verify Graph Studio Plot Inspector: Axes (Reverse X + In ticks) + Annotate + SVG Export
    await page.getByTestId('graph-inspector-tab-axes').click();
    await page.getByTestId('graph-reverse-x-checkbox').check();
    await page.getByTestId('graph-tick-in-btn').click();
    await page.getByTestId('graph-inspector-tab-annotate').click();
    await page.getByTestId('graph-add-annotation-btn').click();
    await expect(page.getByTestId('graph-studio-canvas')).toContainText('Target Ref');

    const [svgDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('graph-export-svg-btn').click(),
    ]);
    expect(svgDownload.suggestedFilename()).toMatch(/\.svg$/);

    // Switch back to Workbook Excel tab and verify `=` Formula Autocomplete Popover
    await page.getByTestId('mdi-tab-spreadsheet').click();
    await page.getByTestId('workbook-tab-lab-summary').click();
    await page.getByTestId('excel-fx-input').fill('=OR');
    await expect(page.getByTestId('excel-formula-autocomplete')).toBeVisible();
    await expect(page.getByTestId('formula-opt-ORIGIN')).toBeVisible();

    // 7c. Code Studio Save as Pipeline -> Execute in Analysis Pipelines
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-code_studio').click();
    await page.getByTestId('code-save-pipeline-btn').click();
    await page.getByTestId('code-pipeline-name-input').fill('E2E Custom Sweep');
    await page.getByTestId('code-confirm-pipeline-btn').click();
    await expect(page.getByTestId('code-pipeline-notice')).toContainText('E2E Custom Sweep');

    await page.getByTestId('mdi-tab-workbench').click();
    await expect(page.getByTestId('pipeline-custom-bar')).toContainText('E2E Custom Sweep');
    await page.getByTestId('pipeline-run-custom-btn').click();
    await expect(page.getByTestId('pipeline-custom-output')).toContainText('E2E Custom Sweep');

    // 7d. Microscopy Studio: Upload real TIFF -> Measure Particles -> Plot Histogram in Graph Studio + 7-bit ASCII TIFF export
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-image_editor').click();
    const w7 = 128;
    const h7 = 96;
    const pix7 = new Uint8Array(w7 * h7).fill(20);
    for (const [cx, cy, r] of [[24, 24, 7], [64, 24, 8], [104, 24, 7], [24, 68, 8], [64, 68, 9], [104, 68, 7]]) {
      for (let y = 0; y < h7; y++) {
        for (let x = 0; x < w7; x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) pix7[y * w7 + x] = 232;
        }
      }
    }
    const entries7 = [
      { tag: 256, type: 4, count: 1, val: w7 },
      { tag: 257, type: 4, count: 1, val: h7 },
      { tag: 258, type: 3, count: 1, val: 8 },
      { tag: 259, type: 3, count: 1, val: 1 },
      { tag: 262, type: 3, count: 1, val: 1 },
      { tag: 273, type: 4, count: 1, val: 8 + 2 + 8 * 12 + 4 },
      { tag: 277, type: 3, count: 1, val: 1 },
      { tag: 279, type: 4, count: 1, val: pix7.length },
    ];
    const hdr7 = 8 + 2 + entries7.length * 12 + 4;
    const tiff7 = Buffer.alloc(hdr7 + pix7.length);
    tiff7[0] = 0x49;
    tiff7[1] = 0x49;
    tiff7.writeUInt16LE(42, 2);
    tiff7.writeUInt32LE(8, 4);
    tiff7.writeUInt16LE(entries7.length, 8);
    entries7.forEach((e, idx) => {
      const off = 10 + idx * 12;
      tiff7.writeUInt16LE(e.tag, off);
      tiff7.writeUInt16LE(e.type, off + 2);
      tiff7.writeUInt32LE(e.count, off + 4);
      if (e.type === 3) tiff7.writeUInt16LE(e.val, off + 8);
      else tiff7.writeUInt32LE(e.val, off + 8);
    });
    tiff7.writeUInt32LE(0, 10 + entries7.length * 12);
    Buffer.from(pix7).copy(tiff7, hdr7);
    await page.getByTestId('microscopy-upload-input').setInputFiles([
      { name: 'real_sem_7d.tif', mimeType: 'image/tiff', buffer: tiff7 },
    ]);
    await page.getByTestId('image-measure-particles-btn').click();
    await expect(page.getByTestId('image-particle-summary')).toContainText('N = 6');

    const [tiffDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('image-export-tiff-btn').click(),
    ]);
    expect(tiffDownload.suggestedFilename()).toMatch(/\.tif$/);
    await expect(page.getByTestId('image-tiff-notice')).toContainText('7-bit ASCII');

    await page.getByTestId('image-send-graph-btn').click();
    await expect(page.getByTestId('mdi-window-graph_studio')).toBeVisible();
    await expect(page.getByTestId('graph-studio-source-badge')).toContainText('Particle');

    monitor.assertClean();
  });

  test('8. v9.5 Micro-Kernel App Store Domain Packs & 4-Way Decoupled Authoring Studios (Notes/ELN, Word A4, Overleaf LaTeX, Slides/Poster)', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 8a. Open App Store modal from "+ Open Tool ▾", switch Domain Pack, toggle an app, verify persistence
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-open-appstore-btn').click();
    await expect(page.getByTestId('appstore-modal')).toBeVisible();
    await expect(page.getByTestId('appstore-card-photo_studio')).toBeVisible();
    await expect(page.getByTestId('appstore-card-cad_studio')).toBeVisible();
    await expect(page.getByTestId('appstore-card-video_director')).toBeVisible();

    await page.getByTestId('appstore-pack-bio_stats').click();
    await expect(page.getByTestId('appstore-toggle-chem_sketch')).not.toBeChecked();
    await expect(page.getByTestId('appstore-toggle-word_docs')).toBeChecked();

    // Switch back to All Installed so all tools are available in the dropdown
    await page.getByTestId('appstore-pack-all_installed').click();
    await expect(page.getByTestId('appstore-toggle-chem_sketch')).toBeChecked();
    await page.getByTestId('appstore-close-btn').click();
    await expect(page.getByTestId('appstore-modal')).not.toBeVisible();

    // Verify localStorage persistence of enabledApps
    const storedApps = await page.evaluate(() => window.localStorage.getItem('labflow.v95.enabledApps'));
    expect(storedApps).toContain('word_docs');
    expect(storedApps).toContain('slides_poster');

    // 8b. Markdown Notes & ELN Studio: Split mode + Blank Note + Lock as ELN Record drawer
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-eln_lims').click();
    await expect(page.getByTestId('eln-lims-view')).toBeVisible();
    await page.getByTestId('notes-new-blank-btn').click();
    await page.getByTestId('notes-mode-split').click();
    await page.getByTestId('notes-markdown-editor').fill('# Daily Run\nObserved $R_s = 0.519$ on [[Sample_A]].');
    await expect(page.getByTestId('notes-markdown-preview')).toContainText('Daily Run');
    await expect(page.getByTestId('notes-markdown-preview')).toContainText('Sample_A');

    // Reveal optional ELN SHA-256 Lock & LIMS drawer
    await expect(page.getByTestId('notes-eln-drawer')).not.toBeVisible();
    await page.getByTestId('notes-eln-lock-toggle').click();
    await expect(page.getByTestId('notes-eln-drawer')).toBeVisible();

    // 8c. Word Docs Studio (A4 WYSIWYG + Lab Asset insertion + Comments + .doc export)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-word_docs').click();
    await expect(page.getByTestId('word-docs-window')).toBeVisible();
    await expect(page.getByTestId('word-a4-page')).toBeVisible();

    await page.getByTestId('word-insert-asset-btn').click();
    await page.getByTestId('word-asset-graph').click();
    await expect(page.getByTestId('word-wysiwyg-editor')).toContainText('Graph Studio');

    await page.getByTestId('word-comment-input').fill('Verify A4 margin & capacitance units');
    await page.getByTestId('word-add-comment-btn').click();
    await expect(page.getByTestId('word-comments-sidebar')).toContainText('Verify A4 margin');

    const [docDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('word-export-doc-btn').click(),
    ]);
    expect(docDownload.suggestedFilename()).toMatch(/\.doc$/);

    // 8d. Overleaf LaTeX 3-Pane Studio (File Tree + New File + Live Preview + XeLaTeX Linter + .tex export)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-manuscripts').click();
    await expect(page.getByTestId('overleaf-latex-studio')).toBeVisible();
    await expect(page.getByTestId('overleaf-file-tree')).toContainText('main.tex');
    await expect(page.getByTestId('overleaf-file-tree')).toContainText('refs.bib');
    await expect(page.getByTestId('overleaf-preview-pane')).toContainText('Results and Discussion');
    await expect(page.getByTestId('overleaf-linter-log')).toContainText('XeLaTeX');

    await page.getByTestId('overleaf-new-file-btn').click();
    await page.getByTestId('overleaf-new-file-input').fill('sections/methods.tex');
    await page.getByTestId('overleaf-confirm-file-btn').click();
    await expect(page.getByTestId('overleaf-file-tree')).toContainText('sections/methods.tex');

    const [texDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('overleaf-download-tex-btn').click(),
    ]);
    expect(texDownload.suggestedFilename()).toMatch(/\.tex$/);

    // 8e. Slides, Poster & Figure 1(a)-(d) Composer (Preset switch + Auto (a)-(d) + SVG Export)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-slides_poster').click();
    await expect(page.getByTestId('slides-poster-window')).toBeVisible();
    await page.getByTestId('slides-preset-figure_panel').click();
    await expect(page.getByTestId('slides-canvas-stage')).toContainText('(a)');
    await expect(page.getByTestId('slides-canvas-stage')).toContainText('(d)');

    await page.getByTestId('slides-add-text-btn').click();
    await page.getByTestId('slides-auto-labels-btn').click();

    const [posterSvgDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('slides-export-svg-btn').click(),
    ]);
    expect(posterSvgDownload.suggestedFilename()).toMatch(/\.svg$/);

    monitor.assertClean();
  });

  test('9. v9.6 Word Pro Ribbon/Outline/Find-Replace, Slides Inline Edit/Themes/Present & Dual-Mode Markdown Scientific Formula/Chemistry Search', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 9a. Markdown Notes Dual-Mode (Direct Visual + Raw Code) + Button Ribbon + Scientific Formula/Chemistry Search
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-eln_lims').click();
    await expect(page.getByTestId('eln-lims-view')).toBeVisible();

    await page.getByTestId('notes-new-blank-btn').click();
    await page.getByTestId('notes-mode-visual').click();
    await expect(page.getByTestId('notes-visual-editor')).toBeVisible();

    // Button-driven formatting directly in Visual mode
    await page.getByTestId('notes-fmt-h2').click();
    await page.getByTestId('notes-fmt-task').click();

    // Search Nernst equation in Traditional Chinese via Scientific Insert Popover
    await page.getByTestId('notes-scientific-picker-btn').click();
    await expect(page.getByTestId('notes-sci-picker-panel')).toBeVisible();
    await page.getByTestId('notes-sci-picker-search').fill('能斯特');
    await page.getByTestId('notes-sci-picker-item-eq-nernst').click();
    await expect(page.getByTestId('notes-visual-editor')).toContainText('E°');

    // Custom chemical formula auto-formatter inside Scientific Insert Popover
    await page.getByTestId('notes-scientific-picker-btn').click();
    await page.getByTestId('notes-sci-picker-custom-chem-input').fill('Fe(NO3)3·9H2O');
    await page.getByTestId('notes-sci-picker-custom-chem-insert').click();
    await expect(page.getByTestId('notes-visual-editor')).toContainText('Fe(NO₃)₃');

    // Switch to Raw Markdown Code mode and verify clean underlying LaTeX syntax
    await page.getByTestId('notes-mode-edit').click();
    const rawMdVal = await page.getByTestId('notes-markdown-editor').inputValue();
    expect(rawMdVal).toContain('$$E = E^\\circ - \\frac{RT}{nF}\\ln Q$$');
    expect(rawMdVal).toContain('$\\mathrm{Fe(NO_{3})_{3}\\cdot 9H_{2}O}$');

    // 9b. Word Docs Pro Ribbon: Outline Sidebar + Find & Replace + Scientific Formula Insert
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-word_docs').click();
    await expect(page.getByTestId('word-docs-window')).toBeVisible();

    await page.getByTestId('word-outline-toggle').click();
    await expect(page.getByTestId('word-outline-sidebar')).toBeVisible();

    await page.getByTestId('word-find-toggle').click();
    await expect(page.getByTestId('word-find-bar')).toBeVisible();
    await page.getByTestId('word-find-input').fill('Untitled');
    await page.getByTestId('word-replace-input').fill('LabFlow-Pro');
    await page.getByTestId('word-replace-all-btn').click();
    await expect(page.getByTestId('word-wysiwyg-editor')).toContainText('LabFlow-Pro');

    await page.getByTestId('word-sci-picker-btn').click();
    await page.getByTestId('word-sci-picker-search').fill('bragg');
    await page.getByTestId('word-sci-picker-item-eq-bragg').click();
    await expect(page.getByTestId('word-wysiwyg-editor')).toContainText('sinθ');

    // 9c. Slides & Poster Pro: Circle + Inline Canvas Text Editing + Alignment + Formula Insert + Theme + Present Mode
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-slides_poster').click();
    await expect(page.getByTestId('slides-poster-window')).toBeVisible();

    await page.getByTestId('slides-add-circle-btn').click();
    await page.getByTestId('slides-add-text-btn').click();
    await expect(page.getByTestId('slides-inline-text-editor')).toBeVisible();
    await page.getByTestId('slides-inline-text-editor').fill('v9.6 Inline Slide Title');
    await page.getByTestId('slides-align-hcenter').click();
    await expect(page.getByTestId('slides-canvas-stage')).toContainText('v9.6 Inline Slide Title');

    await page.getByTestId('slides-sci-picker-btn').click();
    await page.getByTestId('slides-sci-picker-item-eq-dunn').click();
    await expect(page.getByTestId('slides-canvas-stage')).toContainText('k₁ν');

    await page.getByTestId('slides-theme-navy_seminar').click();
    await page.getByTestId('slides-present-btn').click();
    await expect(page.getByTestId('slides-present-overlay')).toBeVisible();
    await page.getByTestId('slides-exit-present-btn').click();
    await expect(page.getByTestId('slides-present-overlay')).not.toBeVisible();

    monitor.assertClean();
  });

  test('10. v9.7 Global Live LabAssetBus Sync, Real Cross-Document Conversion, WikiLink Routing, Slides Rotation/Opacity & Auto-Save Persistence', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 10a. Insert real Graph Studio SVG into Word Docs (check <img> + figure width 75%) and into Slides/Poster
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-word_docs').click();
    await expect(page.getByTestId('word-docs-window')).toBeVisible();

    await page.getByTestId('word-insert-asset-btn').click();
    await page.getByTestId('word-asset-graph').click();
    const wordFigure = page.locator('[data-testid="word-wysiwyg-editor"] figure[data-lab-asset-id="graph-latest"]').first();
    await expect(wordFigure).toBeVisible();
    await expect(wordFigure.locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml/);
    await page.getByTestId('word-fig-width-75').click();
    await expect(wordFigure).toHaveAttribute('data-fig-width', '75');

    // Also insert live Graph Studio SVG into Slides/Poster
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-slides_poster').click();
    await expect(page.getByTestId('slides-poster-window')).toBeVisible();
    await page.getByTestId('slides-add-asset-btn').click();
    await page.getByTestId('slides-asset-graph').click();
    await expect(page.locator('[data-testid="slides-canvas-stage"] image').first()).toBeVisible();

    // Open Graph Studio, update figure title, and publish new version to LabAssetBus
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-graph_studio').click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();
    const graphTitleInput = page.locator('[data-testid="graph-studio-window"] input[type="text"]').first();
    await graphTitleInput.fill('v9.7 Live Synced EIS Plot');
    await page.getByTestId('graph-publish-asset-btn').click();

    // Return to Word Docs -> detect stale asset -> 1-click sync -> button clears & title updates
    const wordTab = page.locator('[data-testid^="mdi-tab-word_docs"]').first();
    await wordTab.click();
    await expect(page.getByTestId('word-sync-assets-btn')).toBeVisible();
    await page.getByTestId('word-sync-assets-btn').click();
    await expect(page.getByTestId('word-sync-assets-btn')).not.toBeVisible();
    await expect(page.getByTestId('word-wysiwyg-editor')).toContainText('v9.7 Live Synced EIS Plot');

    // Return to Slides/Poster -> detect stale asset -> 1-click sync -> button clears
    const slidesTab = page.locator('[data-testid^="mdi-tab-slides_poster"]').first();
    await slidesTab.click();
    await expect(page.getByTestId('slides-sync-assets-btn')).toBeVisible();
    await page.getByTestId('slides-sync-assets-btn').click();
    await expect(page.getByTestId('slides-sync-assets-btn')).not.toBeVisible();

    // Adjust Rotation & Opacity in Slides Object Inspector and export .json project
    await page.getByTestId('slides-rotation-input').fill('25');
    await page.getByTestId('slides-opacity-input').fill('75');
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('slides-save-json-btn').click(),
    ]);
    expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);

    // 10b. Markdown Notes: Clean blank initial note -> type content + live LabAssetBus insert + [[WikiLink]] navigation + Real Escalation to Slides, Word & Overleaf
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-eln_lims').click();
    await expect(page.getByTestId('eln-lims-view')).toBeVisible();

    await page.getByTestId('notes-markdown-editor').fill(
      '# LabFlow E2E Report\n\n## Experimental Objective\nEvaluate curves in [[Graph_Studio]] for reproducible reporting.\n'
    );
    await page.getByTestId('notes-insert-asset-btn').click();
    await page.getByTestId('notes-asset-item-graph-latest').click();
    await expect(page.getByTestId('notes-embedded-asset-graph-latest')).toBeVisible();

    // Click [[Graph_Studio]] WikiLink -> switches to Graph Studio window
    await page.getByTestId('notes-wikilink-Graph_Studio').first().click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();

    // Switch back to Notes -> Escalate to Slides (multi-slide conversion), Word (real HTML), and Overleaf LaTeX
    const notesTab = page.locator('[data-testid^="mdi-tab-eln_lims"]').first();
    await notesTab.click();
    await page.getByTestId('notes-escalate-slides-btn').click();
    await expect(page.getByTestId('slides-poster-window')).toBeVisible();
    await expect(page.getByTestId('slides-canvas-stage')).toContainText('LabFlow E2E Report');

    await notesTab.click();
    await page.getByTestId('notes-escalate-word-btn').click();
    await expect(page.getByTestId('word-docs-window')).toBeVisible();
    await expect(page.getByTestId('word-wysiwyg-editor')).toContainText('Experimental Objective');

    await notesTab.click();
    await page.getByTestId('notes-escalate-latex-btn').click();
    await expect(page.getByTestId('overleaf-latex-studio')).toBeVisible();
    await expect(page.getByTestId('overleaf-file-tree')).toContainText('sections/imported_note.tex');
    await expect(page.getByTestId('overleaf-preview-pane')).toContainText('Experimental Objective');

    // 10c. Auto-Save Persistence across page reload (Word Docs title)
    await wordTab.click();
    await page.getByTestId('word-doc-title-input').fill('v9.7 Persisted Lab Report');
    await expect(page.getByTestId('word-autosave-status')).toBeVisible();
    await page.waitForTimeout(450);

    await page.reload();
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-word_docs').click();
    await expect(page.getByTestId('word-doc-title-input')).toHaveValue('v9.7 Persisted Lab Report');

    monitor.assertClean();
  });

  test('11. v10.0 Microscopy Pro Dual-Space Workstation, HRTEM 2D-FFT, Toolbox Annotations, Undo/Redo, CLAHE/LUT, Batch, Ecosystem Dispatch & Tile 2-Up Fit', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 11a. Launch Microscopy Pro workstation
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-image_editor').click();
    await expect(page.getByTestId('microscopy-pro-studio')).toBeVisible();
    await expect(page.getByTestId('image-editor-canvas')).toBeVisible();

    // 11b. Upload a real 8-bit grayscale TIFF (with periodic lattice fringes) -> open 2D-FFT floating overlay
    await expect(page.getByTestId('microscopy-samples-dropdown')).toHaveCount(0);
    const w11 = 128;
    const h11 = 128;
    const pix11 = new Uint8Array(w11 * h11);
    for (let y = 0; y < h11; y++) {
      for (let x = 0; x < w11; x++) {
        const fringe = 128 + 90 * Math.cos((2 * Math.PI * x) / 8);
        pix11[y * w11 + x] = Math.max(0, Math.min(255, Math.round(fringe)));
      }
    }
    const entries11 = [
      { tag: 256, type: 4, count: 1, val: w11 },
      { tag: 257, type: 4, count: 1, val: h11 },
      { tag: 258, type: 3, count: 1, val: 8 },
      { tag: 259, type: 3, count: 1, val: 1 },
      { tag: 262, type: 3, count: 1, val: 1 },
      { tag: 273, type: 4, count: 1, val: 8 + 2 + 8 * 12 + 4 },
      { tag: 277, type: 3, count: 1, val: 1 },
      { tag: 279, type: 4, count: 1, val: pix11.length },
    ];
    const hdr11 = 8 + 2 + entries11.length * 12 + 4;
    const tiff11 = Buffer.alloc(hdr11 + pix11.length);
    tiff11[0] = 0x49;
    tiff11[1] = 0x49;
    tiff11.writeUInt16LE(42, 2);
    tiff11.writeUInt32LE(8, 4);
    tiff11.writeUInt16LE(entries11.length, 8);
    entries11.forEach((e, idx) => {
      const off = 10 + idx * 12;
      tiff11.writeUInt16LE(e.tag, off);
      tiff11.writeUInt16LE(e.type, off + 2);
      tiff11.writeUInt32LE(e.count, off + 4);
      if (e.type === 3) tiff11.writeUInt16LE(e.val, off + 8);
      else tiff11.writeUInt32LE(e.val, off + 8);
    });
    tiff11.writeUInt32LE(0, 10 + entries11.length * 12);
    Buffer.from(pix11).copy(tiff11, hdr11);
    await page.getByTestId('microscopy-upload-input').setInputFiles([
      { name: 'real_hrtem_lattice.tif', mimeType: 'image/tiff', buffer: tiff11 },
    ]);

    await page.getByTestId('microscopy-fft-toggle').click();
    await expect(page.getByTestId('microscopy-fft-window')).toBeVisible();
    await expect(page.getByTestId('microscopy-fft-readout')).toContainText('d_hkl');
    await expect(page.getByTestId('microscopy-fft-readout')).toContainText('Å');

    // Close 2D-FFT overlay so the full canvas is unobstructed for interactive drawing
    await page.getByTestId('microscopy-fft-toggle').click();
    await expect(page.getByTestId('microscopy-fft-window')).not.toBeVisible();

    // 11c. Draw Line Measure, Parallel, EDS Spot, and Inset Magnifier on canvas + verify Undo/Redo
    const canvas = page.getByTestId('image-editor-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) throw new Error('Microscopy canvas boundingBox missing');

    // Switch inspector to Stats tab to observe measurement count live
    await page.getByTestId('microscopy-tab-stats').click();
    const initialTabText = (await page.getByTestId('microscopy-tab-stats').textContent()) ?? '';
    const initialCountMatch = initialTabText.match(/\((\d+)\)/);
    const initialCount = initialCountMatch ? parseInt(initialCountMatch[1], 10) : 0;

    // Draw Line Measurement
    await page.getByTestId('microscopy-tool-measure').click();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.35);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.35, { steps: 6 });
    await page.mouse.up();

    await expect(page.getByTestId('microscopy-tab-stats')).toContainText(`(${initialCount + 1})`);

    // Draw Parallel Fringes
    await page.getByTestId('microscopy-tool-parallel').click();
    await page.mouse.move(box.x + box.width * 0.28, box.y + box.height * 0.52);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.68, { steps: 6 });
    await page.mouse.up();

    await expect(page.getByTestId('microscopy-tab-stats')).toContainText(`(${initialCount + 2})`);

    // Place EDS Spot & Draw Inset Magnifier
    await page.getByTestId('microscopy-tool-eds').click();
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.25);

    await page.getByTestId('microscopy-tool-inset').click();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.36, { steps: 5 });
    await page.mouse.up();

    // Undo & Redo
    await page.getByTestId('microscopy-undo-btn').click();
    await page.getByTestId('microscopy-redo-btn').click();

    // 11d. Switch to Reciprocal Space mode directly -> confirm reciprocal space 1/nm + Å readout
    await page.getByTestId('microscopy-space-reciprocal').click();
    await expect(page.getByTestId('microscopy-space-reciprocal')).toHaveClass(/bg-blue-600|bg-cyan-600|bg-amber-500|bg-indigo-600/);
    await expect(page.getByTestId('microscopy-stats-summary')).toContainText('Å');

    // 11e. Enhancement controls (Auto 1-99%, CLAHE, Viridis LUT) + Batch Standardize + 7-bit ASCII Project TIFF export
    await page.getByTestId('microscopy-tab-enhance').click();
    await page.getByTestId('microscopy-autostretch-btn').click();
    await page.getByTestId('microscopy-clahe-btn').click();
    await page.getByTestId('microscopy-lut-viridis').click();

    await page.getByTestId('microscopy-batch-toggle').click();
    await expect(page.getByTestId('microscopy-batch-panel')).toBeVisible();
    await page.getByTestId('microscopy-batch-run-btn').click();
    await expect(page.getByTestId('image-tiff-notice')).toBeVisible();
    await page.getByTestId('microscopy-batch-toggle').click();

    await page.getByTestId('image-export-tiff-btn').click();
    await expect(page.getByTestId('image-tiff-notice')).toContainText('7-bit ASCII');

    // 11f. Publish to LabAssetBus + Send to Workbook & Graph Studio
    await page.getByTestId('image-publish-asset-btn').click();
    await page.getByTestId('microscopy-toolbar-workbook-btn').click();
    await expect(page.getByTestId('unified-workbook-studio')).toBeVisible();

    const imgTab = page.locator('[data-testid^="mdi-tab-image_editor"]').first();
    await imgTab.click();
    await page.getByTestId('microscopy-toolbar-graph-btn').click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();

    // 11g. Tile 2-Up above-the-fold zero vertical overflow (< 880px viewport height)
    await page.getByTestId('mdi-layout-tile-split').click();
    await page.waitForTimeout(200);
    const tileFit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }));
    expect(tileFit.scrollH).toBeLessThanOrEqual(Math.max(tileFit.innerH + 10, 880));

    monitor.assertClean();
  });

  test('12. v10.1 Real-Data-First Overhaul: Clean Empty States, Real TIFF+TXT Multi-File Microscopy Filmstrip/Set-Scale/Otsu, Real CSV Multi-Layer Graph Studio & Real Batch Analysis Pipelines', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // Helper: construct a genuine 8-bit grayscale TIFF with 6 bright discs on dark background
    const buildRealTestTiffBuffer = (w: number, h: number): Buffer => {
      const pixels = new Uint8Array(w * h);
      pixels.fill(24);
      const discs = [
        [24, 24, 7],
        [64, 24, 8],
        [104, 24, 7],
        [24, 68, 8],
        [64, 68, 9],
        [104, 68, 7],
      ];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          for (const [cx, cy, r] of discs) {
            if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
              pixels[y * w + x] = 230;
            }
          }
        }
      }
      const entries = [
        { tag: 256, type: 4, count: 1, val: w },
        { tag: 257, type: 4, count: 1, val: h },
        { tag: 258, type: 3, count: 1, val: 8 },
        { tag: 259, type: 3, count: 1, val: 1 },
        { tag: 262, type: 3, count: 1, val: 1 },
        { tag: 273, type: 4, count: 1, val: 8 + 2 + 8 * 12 + 4 },
        { tag: 277, type: 3, count: 1, val: 1 },
        { tag: 279, type: 4, count: 1, val: pixels.length },
      ];
      const headerLen = 8 + 2 + entries.length * 12 + 4;
      const out = Buffer.alloc(headerLen + pixels.length);
      out[0] = 0x49;
      out[1] = 0x49;
      out.writeUInt16LE(42, 2);
      out.writeUInt32LE(8, 4);
      out.writeUInt16LE(entries.length, 8);
      entries.forEach((e, idx) => {
        const off = 10 + idx * 12;
        out.writeUInt16LE(e.tag, off);
        out.writeUInt16LE(e.type, off + 2);
        out.writeUInt32LE(e.count, off + 4);
        if (e.type === 3) out.writeUInt16LE(e.val, off + 8);
        else out.writeUInt32LE(e.val, off + 8);
      });
      out.writeUInt32LE(0, 10 + entries.length * 12);
      Buffer.from(pixels).copy(out, headerLen);
      return out;
    };

    // 12a. Microscopy Pro launches with clean empty dropzone (zero fake SEM auto-load)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-image_editor').click();
    await expect(page.getByTestId('microscopy-pro-studio')).toBeVisible();
    await expect(page.getByTestId('microscopy-empty-dropzone')).toBeVisible();

    // Upload 2 real TIFFs + 1 paired JEOL .txt metadata file -> verify real pixel decode, paired calibration & Filmstrip
    const tiffA = buildRealTestTiffBuffer(128, 96);
    const tiffB = buildRealTestTiffBuffer(128, 96);
    const jeolTxt = Buffer.from(
      '$CM_MAG 50000\n$CM_ACCEL_VOLT 15.0\n$$SM_MICRON_BAR 1000\n$$SM_MICRON_MARKER 100nm\n',
      'utf-8'
    );
    await page.getByTestId('microscopy-upload-input').setInputFiles([
      { name: 'real_sem_A.tif', mimeType: 'image/tiff', buffer: tiffA },
      { name: 'real_sem_A.txt', mimeType: 'text/plain', buffer: jeolTxt },
      { name: 'real_sem_B.tif', mimeType: 'image/tiff', buffer: tiffB },
    ]);

    await expect(page.getByTestId('microscopy-empty-dropzone')).not.toBeVisible();
    await expect(page.getByTestId('microscopy-filmstrip')).toBeVisible();
    await expect(page.getByTestId('microscopy-filmstrip')).toContainText('real_sem_A.tif');
    await expect(page.getByTestId('microscopy-filmstrip')).toContainText('real_sem_B.tif');
    await expect(page.getByTestId('explorer-vault-files')).toBeVisible();

    // Run real Otsu particle segmentation -> detects 6 discs from real pixels
    await page.getByTestId('image-measure-particles-btn').click();
    await expect(page.getByTestId('image-particle-summary')).toBeVisible();
    await expect(page.getByTestId('image-particle-summary')).toContainText('N = 6');

    // Two-Point Manual Set Scale tool
    await page.getByTestId('microscopy-tool-calibrate').click();
    const canvasBox = await page.getByTestId('image-editor-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    if (!canvasBox) throw new Error('Canvas box missing');
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.25, canvasBox.y + canvasBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.65, canvasBox.y + canvasBox.height * 0.5, {
      steps: 6,
    });
    await page.mouse.up();
    await expect(page.getByTestId('microscopy-set-scale-popover')).toBeVisible();
    await page.getByTestId('microscopy-set-scale-value').fill('200');
    await page.getByTestId('microscopy-set-scale-apply').click();
    await expect(page.getByTestId('microscopy-set-scale-popover')).not.toBeVisible();

    // 12b. Graph Studio opens clean empty stage -> import real CSV #1 + overlay real CSV #2 via Column Mapper
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-graph_studio').click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();
    await expect(page.getByTestId('graph-empty-stage')).toBeVisible();

    const csv1 = Buffer.from(
      'Potential_V,Current_mA,Charge_mC\n0.0,1.2,0.5\n0.2,3.4,1.8\n0.4,5.8,3.2\n0.6,4.1,4.9\n0.8,2.0,6.1\n',
      'utf-8'
    );
    const csv2 = Buffer.from(
      'Potential_V,Capacity_Fg\n0.0,180\n0.2,215\n0.4,242\n0.6,228\n0.8,195\n',
      'utf-8'
    );
    await page.getByTestId('graph-empty-file-input').setInputFiles({
      name: 'real_cv_scan1.csv',
      mimeType: 'text/csv',
      buffer: csv1,
    });
    await expect(page.getByTestId('graph-empty-stage')).not.toBeVisible();
    await expect(page.getByTestId('graph-studio-canvas')).toContainText('Current_mA');

    // Open "+ Overlay Real Data" Column Mapper & overlay CSV #2 onto Right Y-Axis
    await page.getByTestId('graph-add-layer-btn').click();
    await expect(page.getByTestId('graph-column-mapper')).toBeVisible();
    await page.getByTestId('graph-mapper-file-input').setInputFiles({
      name: 'real_cap_scan2.csv',
      mimeType: 'text/csv',
      buffer: csv2,
    });
    await page.getByTestId('graph-mapper-yaxis-select').selectOption('right');
    await page.getByTestId('graph-apply-columns-btn').click();
    await expect(page.getByTestId('graph-studio-canvas')).toContainText('Capacity_Fg');

    // Tile 2-Up check with Graph Studio + Microscopy Pro (< 880px fit AND zero state loss across layout switch!)
    await page.getByTestId('mdi-layout-tile-split').click();
    await page.waitForTimeout(200);
    await expect(page.getByTestId('graph-studio-canvas')).toContainText('Capacity_Fg');
    await expect(page.getByTestId('microscopy-filmstrip')).toBeVisible();
    await expect(page.getByTestId('microscopy-filmstrip')).toContainText('real_sem_A.tif');
    const tileFit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }));
    expect(tileFit.scrollH).toBeLessThanOrEqual(Math.max(tileFit.innerH + 10, 880));

    // 12c. Analysis Pipelines real multi-file upload -> [REAL FILE] badge -> real batch summary -> Graph handoff
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-tab-workbench').click();
    await expect(page.getByTestId('pipeline-data-source-bar')).toBeVisible();
    await expect(page.getByTestId('workbench-empty-stage')).toBeVisible();
    await expect(page.getByTestId('pipeline-data-origin-badge')).toHaveAttribute('data-origin', 'empty');

    const gcdReal1 = Buffer.from('Time_s,Potential_V\n0,1.50\n30,0.90\n60,0.00\n', 'utf-8');
    const gcdReal2 = Buffer.from('Time_s,Potential_V\n0,1.46\n15,0.82\n30,0.00\n', 'utf-8');
    await page.getByTestId('pipeline-real-file-input').setInputFiles([
      { name: 'real_gcd_2mA.csv', mimeType: 'text/csv', buffer: gcdReal1 },
      { name: 'real_gcd_5mA.csv', mimeType: 'text/csv', buffer: gcdReal2 },
    ]);
    await expect(page.getByTestId('pipeline-data-origin-badge')).toHaveAttribute('data-origin', 'real-file');
    await expect(page.getByTestId('pipeline-batch-summary')).toBeVisible();
    await expect(page.getByTestId('pipeline-batch-summary')).toContainText('real_gcd_2mA.csv');
    await expect(page.getByTestId('pipeline-batch-summary')).toContainText('real_gcd_5mA.csv');

    // Send real batch output to Graph Studio & verify real curve names appear
    await page.getByTestId('batch-send-graph-btn').click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();
    await expect(page.getByTestId('graph-studio-canvas')).toContainText('real_gcd_2mA.csv');

    monitor.assertClean();
  });

  test('13. v11.0 Photo Studio: App Store Launch, Clean Empty Stage, Real TIFF + Asset Bus Compositing, Magic Wand Cutout, Adjustments/Histogram, Tile 2-Up Fit & Export', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 13a. Open App Store -> verify photo_studio is installed & launchable (no longer coming_soon)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-open-appstore-btn').click();
    await expect(page.getByTestId('appstore-modal')).toBeVisible();
    await expect(page.getByTestId('appstore-card-photo_studio')).toBeVisible();
    await expect(page.getByTestId('appstore-toggle-photo_studio')).toBeChecked();
    await page.getByTestId('appstore-launch-photo_studio').click();
    await expect(page.getByTestId('appstore-modal')).not.toBeVisible();

    // 13b. Real-Data-First clean launch stage (zero fake image auto-loaded)
    await expect(page.getByTestId('photo-studio-window')).toBeVisible();
    await expect(page.getByTestId('photo-empty-stage')).toBeVisible();

    // Build a genuine 8-bit grayscale white-background TIFF (160x120, white bg 255, dark center circle 40)
    const buildWhiteBgTiff = (w: number, h: number): Buffer => {
      const pixels = new Uint8Array(w * h);
      pixels.fill(255);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - w / 2;
          const dy = y - h / 2;
          if (dx * dx + dy * dy <= 34 * 34) {
            pixels[y * w + x] = 42;
          }
        }
      }
      const entries = [
        { tag: 256, type: 4, count: 1, val: w },
        { tag: 257, type: 4, count: 1, val: h },
        { tag: 258, type: 3, count: 1, val: 8 },
        { tag: 259, type: 3, count: 1, val: 1 },
        { tag: 262, type: 3, count: 1, val: 1 },
        { tag: 273, type: 4, count: 1, val: 8 + 2 + 8 * 12 + 4 },
        { tag: 277, type: 3, count: 1, val: 1 },
        { tag: 279, type: 4, count: 1, val: pixels.length },
      ];
      const headerLen = 8 + 2 + entries.length * 12 + 4;
      const out = Buffer.alloc(headerLen + pixels.length);
      out[0] = 0x49;
      out[1] = 0x49;
      out.writeUInt16LE(42, 2);
      out.writeUInt32LE(8, 4);
      out.writeUInt16LE(entries.length, 8);
      entries.forEach((e, idx) => {
        const off = 10 + idx * 12;
        out.writeUInt16LE(e.tag, off);
        out.writeUInt16LE(e.type, off + 2);
        out.writeUInt32LE(e.count, off + 4);
        if (e.type === 3) out.writeUInt16LE(e.val, off + 8);
        else out.writeUInt32LE(e.val, off + 8);
      });
      out.writeUInt32LE(0, 10 + entries.length * 12);
      Buffer.from(pixels).copy(out, headerLen);
      return out;
    };

    // Upload real white-BG TIFF into Photo Studio
    await page.getByTestId('photo-open-file-input').setInputFiles({
      name: 'specimen_whitebg.tif',
      mimeType: 'image/tiff',
      buffer: buildWhiteBgTiff(160, 120),
    });
    await expect(page.getByTestId('photo-empty-stage')).not.toBeVisible();
    await expect(page.getByTestId('photo-canvas')).toBeVisible();
    await expect(page.getByTestId('photo-inspector')).toContainText('specimen_whitebg.tif');

    // 13c. Magic Wand 1-click white background removal -> verify corner alpha becomes 0 & center stays opaque
    await page.getByTestId('photo-tool-wand').click();
    const overlayBox = await page.getByTestId('photo-overlay-canvas').boundingBox();
    expect(overlayBox).not.toBeNull();
    if (!overlayBox) throw new Error('Photo overlay canvas missing');
    await page.mouse.click(overlayBox.x + 8, overlayBox.y + 8);
    await expect(page.getByTestId('photo-wand-cutout-btn')).toBeEnabled();
    await page.getByTestId('photo-wand-cutout-btn').click();

    const pixelAudit = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="photo-canvas"]') as HTMLCanvasElement | null;
      if (!c) return { cornerA: -1, centerA: -1 };
      const ctx = c.getContext('2d');
      if (!ctx) return { cornerA: -1, centerA: -1 };
      const cornerA = ctx.getImageData(4, 4, 1, 1).data[3];
      const centerA = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3];
      return { cornerA, centerA };
    });
    expect(pixelAudit.cornerA).toBe(0);
    expect(pixelAudit.centerA).toBe(255);

    // 13d. Import a live vector layer from Global LabAssetBus & verify multi-layer stack + blend mode
    await page.getByTestId('photo-import-asset-btn').click();
    await expect(page.getByTestId('photo-asset-menu')).toBeVisible();
    await page.getByTestId('photo-asset-menu').locator('button').first().click();
    await expect(page.locator('[data-testid^="photo-layer-row-"]')).toHaveCount(2);
    await page.getByTestId('photo-blend-select').selectOption('multiply');
    await expect(page.getByTestId('photo-blend-select')).toHaveValue('multiply');

    // 13e. Switch to Adjust tab -> verify live RGB Histogram & Interactive Curve + adjust exposure
    await page.getByTestId('photo-tab-adjust').click();
    await expect(page.getByTestId('photo-histogram-svg')).toBeVisible();
    await expect(page.getByTestId('photo-curve-svg')).toBeVisible();
    await page.getByTestId('photo-adj-exposure').fill('0.4');
    await page.getByTestId('photo-adj-contrast').fill('18');

    // 13f. Publish composite to LabAssetBus & Export .lfpsd.json project
    await page.getByTestId('photo-publish-asset-btn').click();
    await expect(page.getByTestId('photo-status-toast')).toBeVisible();
    await page.getByTestId('photo-export-dropdown').click();
    await page.getByTestId('photo-export-lfpsd-btn').click();

    // 13g. Open Slides/Poster + switch to Tile 2-Up -> verify state zero-loss & above-the-fold fit (< 880px)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-slides_poster').click();
    await expect(page.getByTestId('slides-poster-window')).toBeVisible();
    await page.getByTestId('mdi-layout-tile-split').click();
    await page.waitForTimeout(200);
    await expect(page.getByTestId('photo-studio-window')).toBeVisible();
    await expect(page.getByTestId('photo-canvas')).toBeVisible();
    const tileFit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }));
    expect(tileFit.scrollH).toBeLessThanOrEqual(Math.max(tileFit.innerH + 10, 880));

    monitor.assertClean();
  });

  test('14. v12.0 CAD Studio: App Store Launch, Clean Empty Stage, Parametric Lab Fixture & Live Physics, 3-View Drawing SVG + LabAssetBus, Tile 2-Up Fit & Binary STL / .lfcad.json Export', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 14a. Open App Store -> verify cad_studio is installed v12.0 and launch it directly
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-open-appstore-btn').click();
    await expect(page.getByTestId('appstore-modal')).toBeVisible();
    await expect(page.getByTestId('appstore-card-cad_studio')).toBeVisible();
    await page.getByTestId('appstore-launch-cad_studio').click();
    await expect(page.getByTestId('appstore-modal')).not.toBeVisible();

    // 14b. Real-Data-First clean launch stage (zero fake model auto-loaded)
    await expect(page.getByTestId('cad-studio-window')).toBeVisible();
    await expect(page.getByTestId('cad-empty-stage')).toBeVisible();

    // 14c. Create parametric CR2032 Coin-Cell Die fixture -> verify 3D canvas & live physics
    await page.getByTestId('cad-fixture-coin_cell_die').click();
    await expect(page.getByTestId('cad-empty-stage')).not.toBeVisible();
    await expect(page.getByTestId('cad-3d-canvas')).toBeVisible();

    // Record initial volume & mass on Physics tab
    await page.getByTestId('cad-tab-physics').click();
    const initialVolumeText = (await page.getByTestId('cad-metric-volume').textContent()) ?? '';
    const initialMassText = (await page.getByTestId('cad-metric-mass').textContent()) ?? '';
    expect(initialVolumeText).toContain('cm³');
    expect(initialMassText).toContain('g');

    // Switch back to Parameters -> increase height from 18 mm to 30 mm -> confirm volume & mass increase
    await page.getByTestId('cad-tab-params').click();
    await page.getByTestId('cad-param-height').fill('30');
    await page.getByTestId('cad-tab-physics').click();
    const updatedVolumeText = (await page.getByTestId('cad-metric-volume').textContent()) ?? '';
    const updatedMassText = (await page.getByTestId('cad-metric-mass').textContent()) ?? '';
    expect(updatedVolumeText).not.toBe(initialVolumeText);
    expect(updatedMassText).not.toBe(initialMassText);

    // Toggle live cross-section plane
    await page.getByTestId('cad-section-toggle').click();
    await expect(page.getByTestId('cad-studio-window')).toContainText('SECTION');

    // 14d. Switch to 3-View Orthographic Drawing -> verify blueprint SVG rendered & publish to LabAssetBus
    await page.getByTestId('cad-view-drawing').click();
    await expect(page.getByTestId('cad-drawing-view')).toBeVisible();
    await expect(page.getByTestId('cad-drawing-img')).toBeVisible();
    await page.getByTestId('cad-drawing-publish-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();

    // Return to 3D view & export Binary STL + .lfcad.json
    await page.getByTestId('cad-view-3d').click();
    await page.getByTestId('cad-export-dropdown').click();
    await page.getByTestId('cad-export-stl-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();

    await page.getByTestId('cad-export-dropdown').click();
    await page.getByTestId('cad-export-lfcad-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();

    // 14e. Open Word Docs & switch to Tile 2-Up -> verify CAD state preserved & < 880px fit
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-word_docs').click();
    await expect(page.getByTestId('word-docs-window')).toBeVisible();
    await page.getByTestId('mdi-layout-tile-split').click();
    await page.waitForTimeout(200);
    await expect(page.getByTestId('cad-studio-window')).toBeVisible();
    await expect(page.getByTestId('cad-3d-canvas')).toBeVisible();

    const tileFit = await page.evaluate(() => ({
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }));
    expect(tileFit.scrollH).toBeLessThanOrEqual(Math.max(tileFit.innerH + 10, 880));

    monitor.assertClean();
  });

  test('15. v12.1 CAD Studio Pro: Real CSG Boolean Cuts, Two-Part CNC/3D-Print Mold Split, 3-Axis CNC Toolpath & G-Code, OpenSCAD Script, 3D Hand-Drawn Schematic & Revolve 360°', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 15a. Launch CAD Studio via App Store -> Open Blank 3D Part
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-open-appstore-btn').click();
    await page.getByTestId('appstore-launch-cad_studio').click();
    await expect(page.getByTestId('cad-empty-stage')).toBeVisible();
    await page.getByTestId('cad-new-blank-btn').click();
    await expect(page.getByTestId('cad-3d-canvas')).toBeVisible();

    // Record initial solid volume (30 x 20 x 10 = 6.00 cm^3)
    await page.getByTestId('cad-tab-physics').click();
    const volBeforeText = (await page.getByTestId('cad-metric-volume').textContent()) ?? '';
    const volBefore = parseFloat(volBeforeText);
    expect(volBefore).toBeGreaterThan(5.5);

    // 15b. Add M3 Bolt Hole (CSG Cut) -> verify true volume subtraction
    await page.getByTestId('cad-add-bolt_hole').click();
    const volAfterText = (await page.getByTestId('cad-metric-volume').textContent()) ?? '';
    const volAfter = parseFloat(volAfterText);
    expect(volAfter).toBeLessThan(volBefore);

    // 15c. Switch to Mold & CAM tab -> Generate 2-Part Core & Cavity Mold -> Toggle CNC Toolpath & Export .nc G-Code
    await page.getByTestId('cad-tab-cam').click();
    await page.getByTestId('cad-mold-split-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();
    await expect(page.getByTestId('cad-feature-tree')).toContainText('Core');
    await expect(page.getByTestId('cad-feature-tree')).toContainText('Cavity');

    await page.getByTestId('cad-cnc-toolpath-toggle').click();
    await expect(page.getByTestId('cad-studio-window')).toContainText('CNC CAM');
    const [ncDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('cad-export-gcode-btn').click(),
    ]);
    expect(ncDownload.suggestedFilename()).toMatch(/\.nc$/);

    // 15d. OpenSCAD-style Quick Script Drawer -> compile live features
    await page.getByTestId('cad-script-toggle').click();
    await page.getByTestId('cad-script-run-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();

    // 15e. 3D Hand-Drawn Scientific Schematic Mode: Toon Shading + 3D Flow Arrow (A) + 3D Callout (T) + Publish 3D Illustration SVG
    await page.getByTestId('cad-shading-select').selectOption('toon');
    const canvasBox = await page.getByTestId('cad-3d-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    if (!canvasBox) throw new Error('CAD 3D canvas box missing');

    await page.getByTestId('cad-tool-arrow').click();
    await page.getByTestId('cad-callout-text-input').fill('Li+ Flow');
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.35, canvasBox.y + canvasBox.height * 0.65);
    await page.mouse.down();
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.62, canvasBox.y + canvasBox.height * 0.35, { steps: 6 });
    await page.mouse.up();

    await page.getByTestId('cad-tool-callout').click();
    await page.getByTestId('cad-callout-text-input').fill('Mold Cavity');
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(canvasBox.x + canvasBox.width * 0.72, canvasBox.y + canvasBox.height * 0.25, { steps: 6 });
    await page.mouse.up();

    await page.getByTestId('cad-tab-physics').click();
    await expect(page.getByTestId('cad-inspector')).toContainText('(2)');

    await page.getByTestId('cad-publish-illus-btn').click();
    await expect(page.getByTestId('cad-status-toast')).toBeVisible();

    // 15f. Enhanced 2D Sketch -> Revolve 360° Lathe Solid
    await page.getByTestId('cad-view-sketch').click();
    await expect(page.getByTestId('cad-sketch-view')).toBeVisible();
    await page.getByTestId('cad-sketch-revolve-btn').click();
    await expect(page.getByTestId('cad-3d-canvas')).toBeVisible();
    await expect(page.getByTestId('cad-feature-tree')).toContainText('Revolve 360°');

    monitor.assertClean();
  });

  test('16. v13.0 Video Director: Clean 4-Card Startup, Multi-Track Timeline Split (S), Subtitle & Telemetry HUD, LabAssetBus Overlay, Tile 2-Up State Preservation & Exports', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();

    // 16a. Launch Video Director via App Store -> verify clean 4-card Real-Data-First startup stage
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-open-appstore-btn').click();
    await expect(page.getByTestId('appstore-card-video_director')).toBeVisible();
    await page.getByTestId('appstore-launch-video_director').click();

    await expect(page.getByTestId('video-director-window')).toBeVisible();
    await expect(page.getByTestId('vd-startup-stage')).toBeVisible();
    await expect(page.getByTestId('vd-start-card-local')).toBeVisible();
    await expect(page.getByTestId('vd-start-card-vault')).toBeVisible();
    await expect(page.getByTestId('vd-start-card-wizard')).toBeVisible();
    await expect(page.getByTestId('vd-start-card-blank')).toBeVisible();

    // 16b. Verify Load Sample menu is removed and create a clean blank timeline project
    await expect(page.getByTestId('vd-load-sample-btn')).toHaveCount(0);
    await page.getByTestId('vd-create-blank-btn').click();

    await expect(page.getByTestId('vd-program-canvas')).toBeVisible();
    await expect(page.getByTestId('vd-timeline-panel')).toBeVisible();

    // 16c. Add a subtitle on the blank timeline -> verify live subtitle editor
    await page.getByTestId('vd-tab-subtitles_hud').click();
    await page.getByTestId('vd-add-subtitle-btn').click();
    const firstSubInput = page.locator('[data-testid^="vd-subtitle-input-"]').first();
    await expect(firstSubInput).toBeVisible();
    await firstSubInput.fill('Stage I: Verified Operando SEI Nucleation');

    // 16d. Switch to Tile 2-Up with another window -> confirm state zero-loss & above-the-fold fit
    await page.getByTestId('mdi-layout-tile-split').click();
    await expect(page.getByTestId('mdi-tile-stage')).toBeVisible();
    await expect(page.getByTestId('vd-timeline-panel')).toBeVisible();

    const tileBox = await page.getByTestId('video-director-window').boundingBox();
    expect(tileBox).not.toBeNull();
    if (tileBox) {
      expect(tileBox.y + tileBox.height).toBeLessThan(880);
    }

    // 16g. Publish current keyframe to LabAssetBus + export .srt & .lfvid.json
    await page.getByTestId('vd-publish-keyframe-btn').click();
    await expect(page.getByTestId('vd-toast')).toBeVisible();

    await page.getByTestId('vd-export-btn').click();
    const [srtDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('vd-export-srt').click(),
    ]);
    expect(srtDownload.suggestedFilename()).toMatch(/\.srt$/);

    await page.getByTestId('vd-export-btn').click();
    const [projDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('vd-export-project').click(),
    ]);
    expect(projDownload.suggestedFilename()).toMatch(/\.lfvid\.json$/);

    monitor.assertClean();
  });

  test('17. v14.0 Bidirectional Cloud Sync Center (Google Drive & OneDrive Honest OAuth Wizard, 3-Way Dry-Run Diff, Conflict Resolution, Audit Log & Explorer Badges)', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 17a. Verify backend API status returns honest disconnected state for unconfigured Google Drive & OneDrive
    const statusResp = await request.get('/api/v1/cloud-sync/status');
    expect(statusResp.ok()).toBeTruthy();
    const statusJson = await statusResp.json();
    expect(statusJson.accounts.google_drive.connected).toBe(false);
    expect(statusJson.accounts.onedrive.connected).toBe(false);
    expect(statusJson.accounts.google_drive.redirectUri).toContain(
      '/api/v1/cloud-sync/oauth/google_drive/callback'
    );
    expect(statusJson.accounts.onedrive.redirectUri).toContain(
      '/api/v1/cloud-sync/oauth/onedrive/callback'
    );

    // Navigate to Workbench so we can inspect left Project Explorer after closing modal
    await page.getByTestId('nav-page-workbench').click();
    await expect(page.getByTestId('navbar-cloud-sync-pill')).toBeVisible();

    // 17b. Open Cloud Sync Center from top navbar pill -> inspect Accounts & OAuth Setup Wizard
    await page.getByTestId('navbar-cloud-sync-pill').click();
    await expect(page.getByTestId('cloud-sync-modal')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-google-card')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-onedrive-card')).toBeVisible();

    // Expand OAuth Developer Credential Setup Wizard & verify Redirect URIs + encrypted config save
    await page.getByTestId('cloud-sync-wizard-toggle').click();
    await expect(page.getByTestId('cloud-sync-wizard-panel')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-redirect-uri-google_drive')).toContainText(
      '/api/v1/cloud-sync/oauth/google_drive/callback'
    );
    await expect(page.getByTestId('cloud-sync-redirect-uri-onedrive')).toContainText(
      '/api/v1/cloud-sync/oauth/onedrive/callback'
    );

    await page.getByTestId('cloud-sync-client-id-input').fill('9988776655-labflowtest.apps.googleusercontent.com');
    await page.getByTestId('cloud-sync-client-secret-input').fill('GOCSPX-e2e-encrypted-only');
    await page.getByTestId('cloud-sync-save-config-btn').click();
    await expect(page.getByTestId('cloud-sync-toast')).toBeVisible();

    // Confirm saving config still honestly keeps connected: false (no fake connected status!) & leaks zero raw secret
    const postSaveResp = await request.get('/api/v1/cloud-sync/status');
    const postSaveText = await postSaveResp.text();
    const postSaveJson = JSON.parse(postSaveText);
    expect(postSaveJson.accounts.google_drive.hasOAuthConfig).toBe(true);
    expect(postSaveJson.accounts.google_drive.connected).toBe(false);
    expect(postSaveText).not.toContain('GOCSPX-e2e-encrypted-only');

    // 17c. Switch to Sync Profiles tab -> prepare explicit Local Sandbox Mirror diff pair & run Dry-Run 3-way diff
    await page.getByTestId('cloud-sync-tab-profiles').click();
    await page.getByTestId('cloud-sync-profile-provider').selectOption('local_mirror');
    await page.getByTestId('cloud-sync-seed-sandbox-btn').click();
    await expect(page.getByTestId('cloud-sync-toast')).toBeVisible();

    await page.getByTestId('cloud-sync-scan-diff-btn').click();
    await expect(page.getByTestId('cloud-sync-diff-table')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-diff-row-push_create').first()).toBeVisible();
    await expect(page.getByTestId('cloud-sync-diff-row-pull_create').first()).toBeVisible();
    await expect(page.getByTestId('cloud-sync-diff-row-conflict').first()).toBeVisible();

    // Execute bidirectional sync (pushes local-only, pulls remote-only into LabFileVault, preserves conflict for review)
    await page.getByTestId('cloud-sync-execute-btn').click();
    await expect(page.getByTestId('cloud-sync-toast')).toBeVisible();

    // 17d. Switch to Conflicts & Audit Logs tab -> resolve conflict with Keep Both & inspect audit log table
    await page.getByTestId('cloud-sync-tab-conflicts').click();
    await expect(page.getByTestId('cloud-sync-conflicts-list')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-conflict-item').first()).toBeVisible();
    await page.getByTestId('cloud-sync-resolve-keep-both').first().click();
    await expect(page.getByTestId('cloud-sync-toast')).toBeVisible();
    await expect(page.getByTestId('cloud-sync-audit-table')).toContainText('local_mirror');

    // 17e. Close modal -> verify top sync pill & left Project Explorer real-file cloud badge are rendered cleanly
    await page.getByTestId('cloud-sync-close-btn').click();
    await expect(page.getByTestId('cloud-sync-modal')).not.toBeVisible();
    await expect(page.getByTestId('explorer-vault-files')).toBeVisible();
    await expect(page.getByTestId('explorer-vault-cloud-badge').first()).toBeVisible();

    monitor.assertClean();
  });

  test('18. v15.0 Global Settings & Preferences Center + ChemDraw Pro Delocalized Arc, Append+Auto-Tint, Properties DB, 5-Spectra & Validation-Gated Bilingual IUPAC', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 18a. Open Global Settings Modal -> switch to ChemDraw Prefs -> toggle Append+Tint -> verify localStorage persistence
    await expect(page.getByTestId('navbar-settings-btn')).toBeVisible();
    await page.getByTestId('navbar-settings-btn').click();
    await expect(page.getByTestId('settings-preferences-modal')).toBeVisible();

    await page.getByTestId('settings-tab-chemdraw').click();
    await page.getByTestId('settings-template-mode-append').click();
    const persistedMode = await page.evaluate(() => {
      const raw = window.localStorage.getItem('labflow.v15.preferences');
      return raw ? JSON.parse(raw)?.chemdraw?.templateClickMode : null;
    });
    expect(persistedMode).toBe('append');

    // 18b. Inspect Private Chem/Spectral API Vault tab & verify backend SSRF protection + masked status
    await page.getByTestId('settings-tab-private_apis').click();
    await expect(page.getByTestId('settings-private-base-url')).toBeVisible();

    const ssrfResp = await request.post('/api/v1/settings/private-apis', {
      data: { privateBaseUrl: 'http://127.0.0.1:9000/secret' },
    });
    expect(ssrfResp.status()).toBe(400);

    const statusResp = await request.get('/api/v1/settings/private-apis');
    expect(statusResp.ok()).toBeTruthy();
    const statusJson = await statusResp.json();
    expect(typeof statusJson.keys?.PRIVATE_CHEM_API_KEY?.configured).toBe('boolean');

    await page.getByTestId('settings-close-btn').click();
    await expect(page.getByTestId('settings-preferences-modal')).not.toBeVisible();

    // 18c. Launch ChemDraw Pro -> verify stoich removed & Append mode synced from Global Settings
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();
    await expect(page.getByTestId('chem-stoich-workbench')).toHaveCount(0);
    await expect(page.getByTestId('chem-template-mode-append')).toHaveAttribute('aria-pressed', 'true');

    // 18d. Load Imidazole delocalized arc in Replace mode -> verify partial-arc SVG + formula C3H4N2
    await page.getByTestId('chem-template-mode-replace').click();
    await page.getByTestId('chem-preset-select').selectOption('imidazole');
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₃H₄N₂');
    await expect(page.locator('[data-testid="chem-sketch-svg"] [data-delocalized-arc]').first()).toBeVisible();
    const atomCountBeforeAppend = await page.locator('[data-testid^="chem-atom-"]').count();

    // 18e. Switch to Append (Tint) mode -> select Urea -> verify both molecules coexist & appended atoms are tinted
    await page.getByTestId('chem-template-mode-append').click();
    await page.getByTestId('chem-preset-select').selectOption('urea');
    const atomCountAfterAppend = await page.locator('[data-testid^="chem-atom-"]').count();
    expect(atomCountAfterAppend).toBeGreaterThan(atomCountBeforeAppend);
    await expect(page.locator('[data-testid="chem-sketch-svg"] [data-fragment-color]').first()).toBeVisible();

    // 18f. Verify Tab 1 Properties (DB) badges & descriptors
    await expect(page.getByTestId('chem-props-source-badge')).toBeVisible();
    await expect(page.getByTestId('chem-prop-logp')).toBeVisible();
    await expect(page.getByTestId('chem-prop-tpsa')).toBeVisible();

    // 18g. Switch to Tab 2 Multi-Spectra -> verify 1H NMR, MS, IR, Raman & Silverstein/Socrates citation + Graph Studio handoff
    await page.getByTestId('chem-tab-spectra').click();
    await expect(page.getByTestId('chem-spectrum-svg')).toBeVisible();
    await page.getByTestId('chem-spec-kind-ms').click();
    await expect(page.getByTestId('chem-spectrum-svg')).toBeVisible();
    await page.getByTestId('chem-spec-kind-ir').click();
    await expect(page.getByTestId('chem-spectrum-citation')).toContainText('Silverstein');
    await page.getByTestId('chem-spec-kind-raman').click();
    await expect(page.getByTestId('chem-spectrum-citation')).toContainText('Socrates');

    await page.getByTestId('chem-send-spectrum-graph-btn').click();
    await expect(page.getByTestId('mdi-window-graph_studio')).toBeVisible();
    await expect(page.getByTestId('graph-studio-source-badge')).toContainText('Molecular Sketcher');

    // 18h. Return to ChemDraw Pro -> Tab 3 Validation & Bilingual IUPAC (zh-TW)
    await page.getByTestId('mdi-tab-chem_sketch').click();
    await page.getByTestId('chem-template-mode-replace').click();
    await page.getByTestId('chem-preset-select').selectOption('imidazole');
    await page.getByTestId('chem-tab-iupac').click();
    await page.locator('select[aria-label="Language"]').selectOption('zh-TW');
    await expect(page.getByTestId('chem-validation-status')).toHaveAttribute('data-valid', 'true');
    await expect(page.getByTestId('chem-iupac-en')).toContainText('imidazole');
    await expect(page.getByTestId('chem-iupac-local')).toContainText('咪唑');

    // 18i. Trigger invalid 5-valent Carbon -> verify red circle alert on canvas & IUPAC strictly blocked
    await page.getByTestId('chem-test-invalid-c5-btn').click();
    await expect(page.getByTestId('chem-validation-status')).toHaveAttribute('data-valid', 'false');
    await expect(page.locator('[data-testid^="valence-err-circle-"]').first()).toBeVisible();
    await expect(page.getByTestId('chem-validation-issues')).toBeVisible();
    await expect(page.getByTestId('chem-iupac-en')).toHaveCount(0);
    await expect(page.getByTestId('chem-iupac-source')).toHaveAttribute('data-source', 'rejected');

    monitor.assertClean();
  });

  test('19. v15.1 ChemDraw Pro Stability: Benzene Zero-False-Fusion (12 atoms), Ghost Preview, Tap Bond Sprout, Atom Drag + Ctrl+Z Undo & 3D Rotate', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    // 19a. Launch ChemDraw Pro in tabbed MDI layout & clear canvas
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();

    await page.getByTestId('chem-clear-btn').click();
    await expect(page.getByTestId('chem-canvas-stats')).toContainText('0 atoms · 0 bonds');

    // 19b. Select benzene tool -> hover blank canvas (ghost preview visible) -> click to place 1st benzene (6 atoms · 6 bonds)
    await page.getByTestId('chem-tool-benzene').click();
    const svg = page.getByTestId('chem-sketch-svg');
    const svgBox = await svg.boundingBox();
    expect(svgBox).not.toBeNull();
    const dropX = svgBox!.x + svgBox!.width * 0.42;
    const dropY = svgBox!.y + svgBox!.height * 0.5;
    await page.mouse.move(dropX, dropY);
    await expect(page.getByTestId('chem-ghost-ring')).toBeVisible();
    await page.mouse.click(dropX, dropY);
    await expect(page.getByTestId('chem-canvas-stats')).toContainText('6 atoms · 6 bonds');

    // 19c. Hover & click an existing carbon atom -> 2nd benzene attaches cleanly (12 atoms · 13 bonds, 0 valence errors)
    const firstAtom = page.locator('[data-testid="chem-sketch-svg"] [data-testid^="chem-atom-"]').first();
    const atomBox = await firstAtom.boundingBox();
    expect(atomBox).not.toBeNull();
    await page.mouse.move(atomBox!.x + atomBox!.width / 2, atomBox!.y + atomBox!.height / 2);
    await expect(page.getByTestId('chem-ghost-ring')).toBeVisible();
    await page.mouse.click(atomBox!.x + atomBox!.width / 2, atomBox!.y + atomBox!.height / 2);
    await expect(page.getByTestId('chem-canvas-stats')).toContainText('12 atoms · 13 bonds');
    await expect(page.locator('[data-testid^="valence-err-"]')).toHaveCount(0);

    // Verify biphenyl validation & IUPAC naming
    await page.getByTestId('chem-tab-iupac').click();
    await expect(page.getByTestId('chem-validation-status')).toHaveAttribute('data-valid', 'true');
    await expect(page.getByTestId('chem-iupac-en')).toContainText("1,1'-biphenyl");

    // 19d. Select single bond tool -> light tap on an atom sprouts a new bond without leaving a dangling preview line
    await page.getByTestId('chem-tool-single').click();
    const sproutTarget = page.locator('[data-testid="chem-sketch-svg"] [data-testid^="chem-atom-"]').nth(2);
    const sproutBox = await sproutTarget.boundingBox();
    expect(sproutBox).not.toBeNull();
    await page.mouse.click(sproutBox!.x + sproutBox!.width / 2, sproutBox!.y + sproutBox!.height / 2);
    await expect(page.getByTestId('chem-canvas-stats')).toContainText('13 atoms · 14 bonds');
    await expect(page.getByTestId('chem-bond-drag-preview')).toHaveCount(0);

    // 19e. Select tool -> drag an atom -> verify position changed -> Ctrl+Z reverts position
    await page.getByTestId('chem-tool-select').click();
    const dragAtom = page.locator('[data-testid="chem-sketch-svg"] [data-testid^="chem-atom-"]').last();
    const beforeBox = await dragAtom.boundingBox();
    expect(beforeBox).not.toBeNull();
    const startX = beforeBox!.x + beforeBox!.width / 2;
    const startY = beforeBox!.y + beforeBox!.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 46, startY + 26, { steps: 6 });
    await page.mouse.up();

    const afterBox = await dragAtom.boundingBox();
    expect(afterBox).not.toBeNull();
    expect(Math.hypot(afterBox!.x - beforeBox!.x, afterBox!.y - beforeBox!.y)).toBeGreaterThan(15);

    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
    const undoneBox = await dragAtom.boundingBox();
    expect(undoneBox).not.toBeNull();
    expect(Math.hypot(undoneBox!.x - beforeBox!.x, undoneBox!.y - beforeBox!.y)).toBeLessThan(3);

    // 19f. Switch to 2D + 3D split view & drag-rotate + wheel-zoom 3D MolView without crashing
    await page.getByTestId('chem-mode-2d-3d').click();
    const canvas3d = page.getByTestId('molview-3d-canvas');
    await expect(canvas3d).toBeVisible();
    const box3d = await canvas3d.boundingBox();
    expect(box3d).not.toBeNull();
    await page.mouse.move(box3d!.x + box3d!.width / 2, box3d!.y + box3d!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box3d!.x + box3d!.width / 2 + 60, box3d!.y + box3d!.height / 2 - 30, { steps: 6 });
    await page.mouse.up();
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(150);
    await expect(canvas3d).toBeVisible();
    await expect(page.getByTestId('chem-2d-error-boundary')).toHaveCount(0);
    await expect(page.getByTestId('chem-3d-error-boundary')).toHaveCount(0);

    monitor.assertClean();
  });

  test('20. v16.0 Top-Level File Manager × Physical Disk Persistence Across Reload × Universal Studio Save & Reopen Closed Loop', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    const testFileName = 'v16_e2e_imidazole.lfchem.json';
    const testFolderName = 'E2E_V16_Folder';

    // Ensure clean pre-state if a previous run was interrupted
    await request.delete(`/api/v1/workspace-fs/folder?path=${encodeURIComponent('/' + testFolderName)}`).catch(() => undefined);

    // 20a. Open ChemDraw Pro -> load Imidazole (C3H4N2 + delocalized arc) -> click 💾 Save -> persist to backend disk
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();

    await page.getByTestId('chem-template-mode-replace').click();
    await page.getByTestId('chem-preset-select').selectOption('imidazole');
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₃H₄N₂');

    await page.getByTestId('chem-save-workspace-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).toBeVisible();
    await page.getByTestId('save-workspace-filename-input').fill(testFileName);
    await page.getByTestId('save-workspace-confirm-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).not.toBeVisible();
    await expect(page.getByTestId('workspace-save-toast')).toBeVisible();

    // 20b. Switch to top-level "4. File Manager" -> verify file visible & live preview rendered
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId('file-manager-view')).toBeVisible();
    await expect(page.getByTestId('fm-sidebar')).toBeVisible();
    await expect(page.getByTestId('fm-folder-tree')).toBeVisible();

    const fileRow = page.getByTestId(`fm-file-row-${testFileName}`);
    await expect(fileRow).toBeVisible();
    await fileRow.click();
    await expect(page.getByTestId('fm-inspector')).toBeVisible();
    await expect(page.getByTestId('fm-preview-box')).toBeVisible();

    // 20c. Full browser page reload -> return to File Manager -> confirm file is 100% persisted on backend disk!
    await page.reload();
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId('file-manager-view')).toBeVisible();
    await expect(page.getByTestId(`fm-file-row-${testFileName}`)).toBeVisible();

    // 20d. Create custom folder -> move file into it -> switch to Card Grid view and verify card
    await page.getByTestId('fm-new-folder-btn').click();
    await expect(page.getByTestId('fm-new-folder-input')).toBeVisible();
    await page.getByTestId('fm-new-folder-input').fill(testFolderName);
    await page.getByTestId('fm-new-folder-confirm').click();
    await expect(page.getByTestId(`fm-folder-/${testFolderName}`)).toBeVisible();

    await page.getByTestId(`fm-file-row-${testFileName}`).click();
    await page.getByTestId('fm-move-folder-select').selectOption(`/${testFolderName}`);
    await expect(page.getByTestId('fm-notice-banner')).toBeVisible();

    // Filter by the newly created folder & toggle Card Grid view
    await page.getByTestId(`fm-folder-/${testFolderName}`).click();
    await page.getByTestId('fm-view-grid').click();
    await expect(page.getByTestId('fm-card-grid')).toBeVisible();
    await expect(page.getByTestId(`fm-card-${testFileName}`)).toBeVisible();

    // 20e. Clear ChemDraw first (via clicking Open in Studio directly after verifying card selection)
    await page.getByTestId(`fm-card-${testFileName}`).click();
    await page.getByTestId('fm-open-in-studio-btn').click();

    // Must switch back to Workbench & restore Imidazole (C3H4N2 + delocalized arc) in ChemDraw Pro
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₃H₄N₂');
    await expect(page.locator('[data-testid="chem-sketch-svg"] [data-delocalized-arc]').first()).toBeVisible();

    // 20f. Clean up test folder & file on disk via REST API so data/workspace/ remains tidy
    const delResp = await request.delete(
      `/api/v1/workspace-fs/folder?path=${encodeURIComponent('/' + testFolderName)}`
    );
    expect(delResp.ok()).toBeTruthy();

    monitor.assertClean();
  });

  test('21. v16.1 Scientific Hybrid Storage (HDF5 .h5 × Open ZIP .lfchem) × Inspector Trees × One-Click Format Converter × Reload Reopen', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    const wbBase = 'v161_e2e_workbook';
    const wbH5Name = `${wbBase}.h5`;
    const wbCsvName = `${wbBase}.csv`;
    const chemBase = 'v161_e2e_imidazole';
    const chemZipName = `${chemBase}.lfchem`;
    const chemMolName = `${chemBase}.mol`;

    // Helper to clean up any leftover v161_e2e_* files
    const cleanupV161Files = async () => {
      const treeResp = await request.get('/api/v1/workspace-fs/tree');
      if (!treeResp.ok()) return;
      const tree = (await treeResp.json()) as { files?: Array<{ id: string; name: string }> };
      for (const item of tree.files ?? []) {
        if (item.name.startsWith('v161_e2e_')) {
          await request.delete(`/api/v1/workspace-fs/item/${encodeURIComponent(item.id)}`);
        }
      }
    };
    await cleanupV161Files();

    // 21a. Workbook Studio -> Save as HDF5 (.h5 default format)
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-tab-spreadsheet').click();
    await expect(page.getByTestId('sheet-save-workspace-btn')).toBeVisible();
    await page.getByTestId('sheet-save-workspace-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).toBeVisible();

    const formatSelect = page.getByTestId('save-workspace-format-select');
    await expect(formatSelect).toBeVisible();
    await expect(formatSelect).toHaveValue('.h5');
    await expect(page.getByTestId('save-workspace-format-badge')).toBeVisible();

    // Verify all 4 formats exist in picker
    const optionValues = await formatSelect.locator('option').evaluateAll((opts) =>
      opts.map((o) => (o as HTMLOptionElement).value)
    );
    expect(optionValues).toEqual(expect.arrayContaining(['.h5', '.lfwb', '.lfwb.json', '.csv']));

    await page.getByTestId('save-workspace-filename-input').fill(wbH5Name);
    await page.getByTestId('save-workspace-confirm-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).not.toBeVisible();
    await expect(page.getByTestId('workspace-save-toast')).toBeVisible();

    // 21b. File Manager -> inspect HDF5 Group/Dataset Tree -> One-Click convert .h5 -> .csv
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId('file-manager-view')).toBeVisible();
    await expect(page.getByTestId(`fm-file-row-${wbH5Name}`)).toBeVisible();
    await page.getByTestId(`fm-file-row-${wbH5Name}`).click();

    await expect(page.getByTestId('fm-hdf5-tree')).toBeVisible();
    await expect(page.getByTestId('fm-hdf5-tree')).toContainText('float64');

    await expect(page.getByTestId('fm-format-converter')).toBeVisible();
    await page.getByTestId('fm-convert-target-select').selectOption('.csv');
    await page.getByTestId('fm-convert-submit-btn').click();
    await expect(page.getByTestId(`fm-file-row-${wbCsvName}`)).toBeVisible();

    // 21c. Full page reload -> confirm binary .h5 & converted .csv persist on disk & HDF5 tree still renders
    await page.reload();
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId(`fm-file-row-${wbH5Name}`)).toBeVisible();
    await expect(page.getByTestId(`fm-file-row-${wbCsvName}`)).toBeVisible();

    await page.getByTestId(`fm-file-row-${wbH5Name}`).click();
    await expect(page.getByTestId('fm-hdf5-tree')).toBeVisible();
    await page.getByTestId('fm-open-in-studio-btn').click();
    await expect(page.getByTestId('sheet-save-workspace-btn')).toBeVisible();

    // 21d. ChemDraw Pro -> Imidazole -> Save as Open ZIP Container (.lfchem default)
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();
    await page.getByTestId('chem-template-mode-replace').click();
    await page.getByTestId('chem-preset-select').selectOption('imidazole');
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₃H₄N₂');

    await page.getByTestId('chem-save-workspace-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).toBeVisible();
    await expect(page.getByTestId('save-workspace-format-select')).toHaveValue('.lfchem');
    await page.getByTestId('save-workspace-filename-input').fill(chemZipName);
    await page.getByTestId('save-workspace-confirm-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).not.toBeVisible();

    // 21e. File Manager -> inspect Open ZIP contents -> Convert .lfchem -> .mol -> Reopen .lfchem in ChemDraw
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId(`fm-file-row-${chemZipName}`)).toBeVisible();
    await page.getByTestId(`fm-file-row-${chemZipName}`).click();

    await expect(page.getByTestId('fm-zip-contents')).toBeVisible();
    await expect(page.getByTestId('fm-zip-contents')).toContainText('manifest.json');
    await expect(page.getByTestId('fm-zip-contents')).toContainText('structure.mol');
    await expect(page.getByTestId('fm-zip-contents')).toContainText('structure.svg');

    await page.getByTestId('fm-convert-target-select').selectOption('.mol');
    await page.getByTestId('fm-convert-submit-btn').click();
    await expect(page.getByTestId(`fm-file-row-${chemMolName}`)).toBeVisible();

    // Re-select .lfchem and reopen directly in ChemDraw Pro
    await page.getByTestId(`fm-file-row-${chemZipName}`).click();
    await page.getByTestId('fm-open-in-studio-btn').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();
    await expect(page.getByTestId('chem-formula-value')).toContainText('C₃H₄N₂');
    await expect(page.locator('[data-testid="chem-sketch-svg"] [data-delocalized-arc]').first()).toBeVisible();

    // 21f. Clean up all v161 test files
    await cleanupV161Files();
    monitor.assertClean();
  });

  test('22. v17.0 Global De-Branding × Contextual Home Portal × Universal Course Star Map × AI Copilot Disk & StarMap Landing', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);
    await resetAppToCleanExperimenterState(page);

    const cleanupV17Files = async () => {
      const treeResp = await request.get('/api/v1/workspace-fs/tree');
      if (!treeResp.ok()) return;
      const tree = (await treeResp.json()) as { files?: Array<{ id: string; name: string }> };
      for (const item of tree.files ?? []) {
        if (item.name.startsWith('V17_E2E_') || item.name.startsWith('Explain_Gibbs_')) {
          await request.delete(`/api/v1/workspace-fs/item/${encodeURIComponent(item.id)}`);
        }
      }
    };
    await cleanupV17Files();

    // 22a. Contextual Home Portal: switch presets, add & toggle persistent Personal Study Todo
    await expect(page.getByTestId('home-preset-course')).toBeVisible();
    await page.getByTestId('home-preset-engineering').click();
    await expect(page.getByTestId('home-quick-card-qe-cad')).toBeVisible();
    await page.getByTestId('home-preset-course').click();
    await expect(page.getByTestId('home-quick-card-qc-notes')).toBeVisible();

    await page.getByTestId('home-todo-input').fill('Review Organic Chem SN1 vs SN2 before midterm');
    await page.getByTestId('home-todo-tag').fill('Midterm');
    await page.getByTestId('home-todo-add-btn').click();
    await expect(page.getByTestId('home-personal-todo-card')).toContainText(
      'Review Organic Chem SN1 vs SN2 before midterm'
    );

    // Real Workspace Files card present
    await expect(page.getByTestId('home-real-recent-files')).toBeVisible();

    // 22b. Universal Knowledge Star Map: Course mode -> create 2 linked notes -> auto semantic edge appears
    await page.getByTestId('nav-page-derivation').click();
    await expect(page.getByTestId('star-map-derivation-page')).toBeVisible();
    await page.getByTestId('starmap-mode-course').click();
    await expect(page.getByTestId('starmap-empty-state')).toBeVisible();

    const edgesBefore = await page.getByTestId('starmap-semantic-edge').count();
    expect(edgesBefore).toBe(0);

    // Create Course Note #1
    await page.getByTestId('starmap-add-node-btn').click();
    await expect(page.getByTestId('starmap-new-node-form')).toBeVisible();
    await page.getByTestId('starmap-new-node-title').fill('SN2 Concerted Mechanism');
    await page.getByTestId('starmap-new-node-group').fill('Organic Chem CHM-202');
    await page.getByTestId('starmap-new-node-tags').fill('OrganicChem, Midterm');
    await page
      .getByTestId('starmap-new-node-content')
      .fill('Backside nucleophilic attack with inversion of stereochemistry; contrast with [[Carbocation Stability]].');
    await page.getByTestId('starmap-new-node-submit').click();

    // Create Course Note #2 linking back via [[WikiLink]] + shared tag
    await page.getByTestId('starmap-add-node-btn').click();
    await page.getByTestId('starmap-new-node-title').fill('Carbocation Stability');
    await page.getByTestId('starmap-new-node-group').fill('Organic Chem CHM-202');
    await page.getByTestId('starmap-new-node-tags').fill('OrganicChem, Midterm');
    await page
      .getByTestId('starmap-new-node-content')
      .fill('Tertiary carbocations stabilize SN1 pathways unlike [[SN2 Concerted Mechanism]].');
    await page.getByTestId('starmap-new-node-submit').click();

    const edgesAfter = await page.getByTestId('starmap-semantic-edge').count();
    expect(edgesAfter).toBeGreaterThan(edgesBefore);

    // 22c. Open Universal AI Copilot -> send study prompt -> land reply into Star Map & save .md to disk
    await page.getByTestId('navbar-ai-copilot-btn').click();
    await expect(page.getByTestId('ai-copilot-drawer')).toBeVisible();
    await expect(page.getByTestId('ai-copilot-context-bar')).toBeVisible();
    await expect(page.getByTestId('ai-copilot-status-badge')).toBeVisible();

    await page.getByTestId('ai-copilot-input').fill('Explain Gibbs Free Energy and Nernst Equation');
    await page.getByTestId('ai-copilot-send-btn').click();

    const addStarBtn = page.getByTestId('ai-add-starmap-btn').last();
    await expect(addStarBtn).toBeVisible();
    await addStarBtn.click();
    await expect(page.getByTestId('ai-copilot-toast')).toBeVisible();

    const saveMdBtn = page.getByTestId('ai-save-md-btn').last();
    await saveMdBtn.click();
    await expect(page.getByTestId('ai-copilot-toast')).toContainText('.md');

    await page.getByTestId('ai-copilot-close-btn').click();

    // 22d. Verify AI Copilot saved .md file persisted in top-level File Manager
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId('file-manager-view')).toBeVisible();
    await expect(page.locator('[data-testid^="fm-file-row-Explain_Gibbs_"]').first()).toBeVisible();

    // 22e. Verify Workbench de-branding in zh-TW & cleaned Project Explorer (zero massMg cascade bar)
    await page.getByTestId('language-switcher').selectOption('zh-TW');
    await expect(page.getByTestId('nav-page-workbench')).toContainText('綜合工作台');
    await expect(page.getByTestId('navbar-ai-copilot-btn')).toContainText('AI 助手');
    await page.getByTestId('nav-page-workbench').click();
    await expect(page.getByTestId('dynamic-explorer-sidebar')).toBeVisible();
    await expect(page.getByTestId('explorer-action-cascade')).toHaveCount(0);

    await cleanupV17Files();
    monitor.assertClean();
  });

  test('23. v18.0 Molecular & Crystal Studio: Inorganic CIF Import & 3D Polyhedra, COD/MP Crystal Lookup, Theoretical Powder XRD, Organic/Inorganic Doping & Vegard Shift, and .cif File Manager Persistence', async ({
    page,
    request,
  }) => {
    const monitor = attachErrorMonitor(page);

    const cleanupV18Files = async () => {
      const treeResp = await request.get('/api/v1/workspace-fs/tree');
      if (!treeResp.ok()) return;
      const tree = await treeResp.json();
      for (const f of tree.files ?? []) {
        if (String(f.name).toLowerCase().endsWith('.cif') && String(f.name).includes('v18_test')) {
          await request.delete(`/api/v1/workspace-fs/item/${encodeURIComponent(f.id)}`);
        }
      }
    };
    await cleanupV18Files();
    await resetAppToCleanExperimenterState(page);

    // 23a. Verify backend /api/v1/chem/crystal-lookup & Settings Materials Project + COD OPTIMADE controls
    const lookupApiResp = await request.post('/api/v1/chem/crystal-lookup', {
      data: { query: 'NaCl' },
    });
    expect(lookupApiResp.ok()).toBeTruthy();
    const lookupJson = await lookupApiResp.json();
    expect(lookupJson.crystal).toBeTruthy();
    expect(lookupJson.cifText).toContain('_cell_length_a');
    expect(['private_api', 'materials_project', 'cod', 'reference']).toContain(lookupJson.sourceTier);

    await page.getByTestId('navbar-settings-btn').click();
    await expect(page.getByTestId('settings-preferences-modal')).toBeVisible();
    await page.getByTestId('settings-tab-private_apis').click();
    await expect(page.getByTestId('settings-key-input-MATERIALS_PROJECT_API_KEY')).toBeVisible();
    await expect(page.getByTestId('settings-enable-cod-optimade')).toBeVisible();
    await page.getByTestId('settings-close-btn').click();

    // 23b. Open Molecular & Crystal Studio -> switch to Inorganic Crystal / CIF mode
    await page.getByTestId('nav-page-workbench').click();
    await page.getByTestId('mdi-layout-tabbed').click();
    await page.getByTestId('mdi-open-tool-dropdown').click();
    await page.getByTestId('mdi-add-chem_sketch').click();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();

    await page.getByTestId('chem-mode-crystal').click();
    await expect(page.getByTestId('chem-crystal-stage')).toBeVisible();
    await expect(page.getByTestId('crystal-viewport-canvas')).toBeVisible();
    await expect(page.getByTestId('crystal-formula-readout')).toContainText('MnCo2O4');

    // Switch crystal rendering style & supercell
    await page.getByTestId('crystal-style-ball-stick').click();
    await page.getByTestId('crystal-style-polyhedra').click();
    await page.getByTestId('crystal-supercell-select').selectOption('2x1x1');
    await page.getByTestId('crystal-supercell-select').selectOption('1x1x1');

    // Upload a real .cif file (NaCl) via file input -> verify density ~2.164 g/cm³
    const naclCifText = [
      'data_NaCl_Halite',
      "_chemical_formula_sum 'NaCl'",
      '_cell_length_a 5.6402',
      '_cell_length_b 5.6402',
      '_cell_length_c 5.6402',
      '_cell_angle_alpha 90',
      '_cell_angle_beta 90',
      '_cell_angle_gamma 90',
      "_symmetry_space_group_name_H-M 'Fm-3m'",
      'loop_',
      '_atom_site_label',
      '_atom_site_type_symbol',
      '_atom_site_fract_x',
      '_atom_site_fract_y',
      '_atom_site_fract_z',
      '_atom_site_occupancy',
      'Na1 Na 0.0 0.0 0.0 1.0',
      'Cl1 Cl 0.5 0.5 0.5 1.0',
    ].join('\n');
    await page.getByTestId('chem-cif-file-input').setInputFiles({
      name: 'NaCl_test.cif',
      mimeType: 'chemical/x-cif',
      buffer: Buffer.from(naclCifText, 'utf8'),
    });
    await expect(page.getByTestId('crystal-formula-readout')).toContainText('NaCl');
    await expect(page.getByTestId('crystal-density-readout')).toContainText('2.16');

    // Switch back to MnCo2O4 spinel reference preset for XRD + Doping workflow
    await page.getByTestId('chem-crystal-preset-select').selectOption('mnco2o4');
    await expect(page.getByTestId('crystal-formula-readout')).toContainText('MnCo2O4');

    // 23c. Switch to Theoretical Powder XRD tab -> verify SVG + peak table
    await page.getByTestId('chem-tab-xrd').click();
    await expect(page.getByTestId('chem-panel-xrd')).toBeVisible();
    await expect(page.getByTestId('chem-xrd-svg')).toBeVisible();
    await expect(page.getByTestId('chem-xrd-peak-first')).toBeVisible();

    const firstPeakBefore = await page.getByTestId('chem-xrd-peak-first').textContent();

    // 23d. Switch to Doping & Concentration tab -> verify default 5 at.% Fe doping, then test 15 at.% Ba Vegard shift
    await page.getByTestId('chem-tab-doping').click();
    await expect(page.getByTestId('chem-panel-doping')).toBeVisible();
    await expect(page.getByTestId('chem-doping-row-Fe')).toBeVisible();
    await page.getByTestId('chem-doping-apply-btn').click();
    await expect(page.getByTestId('crystal-formula-readout')).toContainText('Fe');

    await page.getByTestId('chem-doping-species-0').fill('Ba');
    await page.getByTestId('chem-doping-amount-0').fill('15');
    await expect(page.getByTestId('chem-doping-row-Ba')).toBeVisible();
    await page.getByTestId('chem-doping-apply-btn').click();
    await expect(page.getByTestId('crystal-formula-readout')).toContainText('Ba');

    // Re-check Theoretical XRD tab -> first peak 2θ should have shifted due to Vegard's Law
    await page.getByTestId('chem-tab-xrd').click();
    const firstPeakAfter = await page.getByTestId('chem-xrd-peak-first').textContent();
    expect(firstPeakAfter).not.toEqual(firstPeakBefore);

    // Save doped .cif to File Manager
    await page.getByTestId('chem-save-workspace-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).toBeVisible();
    await page.getByTestId('save-workspace-filename-input').fill('v18_test_BaMnCo2O4.cif');
    await page.getByTestId('save-workspace-confirm-btn').click();
    await expect(page.getByTestId('save-to-workspace-modal')).not.toBeVisible();
    await expect(page.getByTestId('workspace-save-toast')).toBeVisible();

    // Send XRD to Graph Studio -> confirm Graph Studio receives it cleanly
    await page.getByTestId('chem-xrd-send-graph-btn').click();
    await expect(page.getByTestId('graph-studio-window')).toBeVisible();

    // 23e. Navigate to File Manager -> select saved .cif -> verify CIF preview card
    await page.getByTestId('nav-page-files').click();
    await expect(page.getByTestId('file-manager-view')).toBeVisible();
    const cifRow = page.locator('[data-testid="fm-file-row-v18_test_BaMnCo2O4.cif"]').first();
    await expect(cifRow).toBeVisible();
    await cifRow.click();
    await expect(page.getByTestId('fm-cif-preview')).toBeVisible();
    await expect(page.getByTestId('fm-cif-preview')).toContainText('Fd-3m');

    await cleanupV18Files();
    monitor.assertClean();
  });

  test('24. v1.0 RC (v19.0) UX Consolidation: Slim Navbar, Clean 2-Column Home & Onboarding, Ctrl+K Command Palette, Collapsible Sidebar, Crystal Progressive Disclosure & System Status', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetAppToCleanExperimenterState(page);
    await page.getByTestId('language-switcher').selectOption('zh-TW');

    // 24a. Verify slim navbar (⌘K trigger, compact Role Dropdown, no horizontal overflow) & clean Home Portal + Onboarding Card
    await expect(page.getByTestId('navbar-command-palette-btn')).toBeVisible();
    await expect(page.getByTestId('role-dropdown-trigger')).toBeVisible();
    await expect(page.getByTestId('home-portal-view')).toBeVisible();
    await expect(page.getByTestId('home-onboarding-card')).toBeVisible();

    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2
    );
    expect(homeOverflow).toBe(true);

    // 24b. Press Ctrl+K -> Command Palette opens -> search molecular/crystal studio -> Enter launches it directly in Workbench
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('command-palette-modal')).toBeVisible();
    await page.getByTestId('command-palette-input').fill('cif');
    await expect(page.getByTestId('command-palette-item-studio:chem_sketch')).toBeVisible();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('command-palette-modal')).not.toBeVisible();
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();

    // 24c. Verify real disk workspace files section is primary and demo projects accordion is completely removed
    await expect(page.getByTestId('explorer-vault-files')).toBeVisible();
    await expect(page.getByTestId('explorer-demo-accordion')).toHaveCount(0);
    await expect(page.getByTestId('explorer-mode-star-cluster')).toHaveCount(0);

    // Collapse left Project Explorer sidebar and assert MDI stage expands by >= 180px
    const stageBefore = await page.getByTestId('mdi-subwindow-host').boundingBox();
    expect(stageBefore).not.toBeNull();
    await page.getByTestId('explorer-collapse-btn').click();
    await expect(page.getByTestId('explorer-collapsed-rail')).toBeVisible();
    const stageAfter = await page.getByTestId('mdi-subwindow-host').boundingBox();
    expect(stageAfter).not.toBeNull();
    expect(stageAfter!.width - stageBefore!.width).toBeGreaterThanOrEqual(180);

    const workbenchOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2
    );
    expect(workbenchOverflow).toBe(true);

    // 24d. Progressive Disclosure in Molecular & Crystal Studio (2D shows organic SMILES bar; Crystal hides it)
    await page.getByTestId('chem-mode-2d').click();
    await expect(page.getByTestId('chem-organic-toolbar')).toBeVisible();

    await page.getByTestId('chem-mode-crystal').click();
    await expect(page.getByTestId('chem-crystal-stage')).toBeVisible();
    await expect(page.getByTestId('chem-organic-toolbar')).toHaveCount(0);
    await expect(page.getByTestId('chem-crystal-toolbar-context')).toBeVisible();

    // Re-expand sidebar so clean default state is verified
    await page.getByTestId('explorer-expand-btn').click();
    await expect(page.getByTestId('explorer-collapse-btn')).toBeVisible();

    // 24e. Settings -> System Status diagnostics tab displays live backend, disk, vault & cloud cards
    await page.getByTestId('navbar-settings-btn').click();
    await expect(page.getByTestId('settings-preferences-modal')).toBeVisible();
    await page.getByTestId('settings-tab-system_status').click();
    await expect(page.getByTestId('settings-pane-system-status')).toBeVisible();
    await expect(page.getByTestId('status-card-backend')).toContainText('1.0.0');
    await expect(page.getByTestId('status-card-disk')).toContainText('data/workspace/');
    await expect(page.getByTestId('status-card-vault')).toBeVisible();
    await expect(page.getByTestId('status-card-cloud')).toBeVisible();

    // Verify Reset Onboarding Guide button works cleanly
    await page.getByTestId('settings-reset-onboarding-btn').click();
    await expect(page.getByTestId('settings-status-banner')).toBeVisible();

    monitor.assertClean();
  });

  test('25. v19.1 Molecular & Crystal Studio Consolidation: Grouped Tool Palette, 2D Zoom/Fit View, Selection Ctrl+D Duplicate & Flip H, Inorganic Context-Aligned Deck (Zero Aspirin/Urea Leak) & Collapsible Height Expansion', async ({
    page,
  }) => {
    const monitor = attachErrorMonitor(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetAppToCleanExperimenterState(page);
    await page.getByTestId('language-switcher').selectOption('zh-TW');

    // 25a. Launch Molecular & Crystal Studio in Workbench via Command Palette
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('command-palette-modal')).toBeVisible();
    await page.getByTestId('command-palette-input').fill('分子');
    await expect(page.getByTestId('command-palette-item-studio:chem_sketch')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('chemdraw-pro-studio')).toBeVisible();

    // Verify modular grouped 2-column tool palette with keyboard shortcut tooltips, FG dropdown, Import Structure & 3D pane
    await expect(page.getByTestId('chem-tool-group-selection-erase')).toBeVisible();
    await expect(page.getByTestId('chem-tool-group-bonds-delocalized')).toBeVisible();
    await expect(page.getByTestId('chem-tool-group-rings')).toBeVisible();
    await expect(page.getByTestId('chem-tool-group-charges-arrows')).toBeVisible();
    await expect(page.getByTestId('chem-tool-single')).toHaveAttribute('title', /\[1\]/);
    await expect(page.getByTestId('chem-tool-benzene')).toHaveAttribute('title', /\[B\]/);
    await expect(page.getByTestId('chem-fg-select')).toBeVisible();
    await expect(page.getByTestId('chem-import-struct-btn')).toBeVisible();
    await expect(page.getByTestId('molview-3d-pane')).toBeVisible();

    // 25b. Verify 2D Canvas Zoom & Fit View
    const svg = page.getByTestId('chem-sketch-svg');
    const vbBefore = (await svg.getAttribute('viewBox')) ?? '';
    await page.getByTestId('chem-zoom-in-btn').click();
    await expect(page.getByTestId('chem-zoom-readout')).toContainText('120%');
    const vbZoomed = (await svg.getAttribute('viewBox')) ?? '';
    expect(vbZoomed).not.toEqual(vbBefore);

    await page.getByTestId('chem-fit-view-btn').click();
    const vbFitted = (await svg.getAttribute('viewBox')) ?? '';
    expect(vbFitted).not.toEqual(vbZoomed);

    // 25c. Select all atoms (Ctrl+A) -> verify Selection Transform Bar -> Ctrl+D Duplicate -> Flip H
    const atomLocator = page.locator('[data-testid^="chem-atom-"]');
    const initialAtomCount = await atomLocator.count();
    expect(initialAtomCount).toBeGreaterThanOrEqual(6);

    await page.getByTestId('chemdraw-pro-studio').focus();
    await page.keyboard.press('Control+a');
    await expect(page.getByTestId('chem-selection-bar')).toBeVisible();

    await page.keyboard.press('Control+d');
    await expect(atomLocator).toHaveCount(initialAtomCount * 2);

    const firstAtomBeforeFlip = await atomLocator.first().boundingBox();
    await page.getByTestId('chem-sel-flip-h').click();
    const firstAtomAfterFlip = await atomLocator.first().boundingBox();
    expect(firstAtomBeforeFlip).not.toBeNull();
    expect(firstAtomAfterFlip).not.toBeNull();

    // Verify Organic Properties tab no longer pre-fills hardcoded 'urea'
    await expect(page.getByTestId('chem-scidata-query-input')).toHaveValue('');

    // 25d. Switch to Inorganic Crystal / CIF mode -> verify bottom deck switches strictly to inorganic tabs with ZERO organic aspirin/urea leak
    await page.getByTestId('chem-mode-crystal').click();
    await expect(page.getByTestId('chem-crystal-stage')).toBeVisible();
    await expect(page.getByTestId('chem-intel-workbench')).toHaveAttribute('data-context', 'inorganic');
    await expect(page.getByTestId('chem-tab-crystal_props')).toBeVisible();
    await expect(page.getByTestId('chem-tab-xrd')).toBeVisible();
    await expect(page.getByTestId('chem-tab-doping')).toBeVisible();
    await expect(page.getByTestId('chem-tab-lattice_vib')).toBeVisible();
    await expect(page.getByTestId('chem-tab-properties')).toHaveCount(0);
    await expect(page.getByTestId('chem-tab-iupac')).toHaveCount(0);

    // Inspect Crystal Properties & DB tab + Lattice Vibrations tab -> confirm MnCo2O4 and zero C9H8O4 / urea residual
    await page.getByTestId('chem-tab-crystal_props').click();
    await expect(page.getByTestId('chem-panel-crystal-props')).toBeVisible();
    await expect(page.getByTestId('chem-panel-crystal-props')).toContainText('MnCo2O4');
    const deckTextCrystal = ((await page.getByTestId('chem-intel-workbench').textContent()) ?? '').toLowerCase();
    const barTextCrystal = ((await page.getByTestId('chem-analysis-bar').textContent()) ?? '').toLowerCase();
    expect(deckTextCrystal).not.toContain('c9h8o4');
    expect(deckTextCrystal).not.toContain('urea');
    expect(barTextCrystal).not.toContain('c9h8o4');
    expect(barTextCrystal).not.toContain('c₉h₈o₄');

    await page.getByTestId('chem-tab-lattice_vib').click();
    await expect(page.getByTestId('chem-panel-lattice-vib')).toBeVisible();

    // 25e. Collapse Scientific Analysis Deck -> confirm crystal stage height expands cleanly
    const stageBoxExpanded = await page.getByTestId('chem-crystal-stage').boundingBox();
    expect(stageBoxExpanded).not.toBeNull();
    await page.getByTestId('chem-toggle-workbench-btn').click();
    await expect(page.getByTestId('chem-intel-workbench')).toHaveCount(0);
    await page.waitForTimeout(220);
    const stageBoxCollapsed = await page.getByTestId('chem-crystal-stage').boundingBox();
    expect(stageBoxCollapsed).not.toBeNull();
    expect(stageBoxCollapsed!.height).toBeGreaterThan(stageBoxExpanded!.height + 100);

    monitor.assertClean();
  });
});







