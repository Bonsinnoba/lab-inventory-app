export type SupportGuide = {
  id: string;
  title: string;
  steps: readonly string[];
  path?: string;
  screenshot?: { file: string; caption: string };
  note?: string;
  keywords?: string;
};

type Topic = { title: string; guides: SupportGuide[] };

function guide(id: string, title: string, path: string | undefined, steps: string[], details: Pick<SupportGuide, 'screenshot' | 'note' | 'keywords'> = {}): SupportGuide {
  return { id, title, path, steps, ...details };
}

export const supportTopics: Topic[] = [
  {
    title: 'Getting started and syncing',
    guides: [
      guide('sign-in', 'Sign in and prepare to work offline', undefined, [
        'For a first sign-in, start the server configured for your lab and open LabOS. Enter the username and password issued by your lab administrator, then choose Sign In.',
        'Check the connection indicator in the workspace header. Open its menu and use the sync action if you need to refresh the records available on this PC.',
        'While connected, open the projects and files you’ll need. Keep a copy of each required file on this PC and check its availability in Resources.',
        'When disconnected, use the desktop app with your previously authorized account while its offline access is valid. Save your work as usual and check the sync indicator for pending changes.',
        'Reconnect to the same lab server and sign in again if requested. Wait for pending changes to reduce before closing LabOS or switching accounts.',
      ], { note: 'First-time sign-in, shared administration, original online files, and server-backed AI require connectivity. Local file availability is listed separately from record availability.', keywords: 'login Docker standalone server sync disconnected pending connection' }),
      guide('sync-conflicts', 'Review a sync error or conflict', '/sync/conflicts', [
        'Open the sync indicator to see whether the server is unreachable, work is queued, or a record needs attention. Confirm that the server is running and that you’re signed into the same lab before retrying.',
        'Open Sync conflicts in the sidebar and select the record. Read the reason and compare the versions the page makes available.',
        'Use the action offered for that conflict. Keeping the server copy can discard the pending edit. Keeping a local change may require a fresh version or permission on the server.',
        'After resolving it, sync again and reopen the affected record. Confirm that the intended version is visible.',
      ]),
      guide('find-records', 'Find and open a lab record', '/search', [
        'Use the workspace search box, the Search tool on the right, or Ctrl+K (Command+K on Mac). Enter a record name, SKU, or keyword.',
        'Choose a result type or open the full Search page to narrow a long list. Select a result to open that record.',
        'If a link leads to a list, look for the highlighted record. Clear filters or refresh the relevant page if it cannot be found. Access depends on your role and the copies available here.',
      ], { keywords: 'global search shortcut deep link highlight navigation' }),
      guide('dashboard', 'Read the dashboard and plan your day', '/dashboard', [
        'Open Dashboard. Review the active projects, overdue work, upcoming tasks, and low stock that your account can see.',
        'Open a named project, task, or item from its card to act on it. Use the project workspace to see its complete task or experiment list.',
        'Refresh the dashboard after syncing if you need a more recent picture. Read any local snapshot or unavailable-section messages before using the totals.',
      ]),
    ],
  },
  {
    title: 'Inventory and equipment',
    guides: [
      guide('add-item', 'Add or edit an inventory item', '/inventory', [
        'Open Inventory and choose Add Item. Enter a name and choose a Type such as Component, Tool, or Equipment. Add a category and unit if they help you find or count the item.',
        'Enter the initial quantity and storage location. Fill in supplier, part number, costs, or equipment identifiers as appropriate. Leave SKU blank to let LabOS generate one.',
        'Save, then find the item by name or SKU. Open it and use Edit to correct details. Use the Movements tab for changes to physical stock.',
        'To update several statuses, select the relevant inventory rows and use Bulk status. Verify the selection before confirming a bulk change or deletion.',
      ], { screenshot: { file: 'inventory', caption: 'Inventory in Demo Lab, showing a sample component and the Add Item and import actions.' }, keywords: 'component equipment supplier stock name location asset tag delete filter' }),
      guide('item-information', 'Add formatted reference information', '/inventory', [
        'Open Inventory, select an item, and stay on the Details tab. Scroll to the full-width Item information section.',
        'Choose Add information or Edit information. Paste specifications, a pinout, setup notes, or a formatted table into the editor.',
        'Select text and use the toolbar for headings, bold, italics, lists, or inline code. Use Insert table for a new table. Review pasted rows and columns before saving.',
        'Choose Save information. Reopen the item to check the formatted result. Use Condition Notes for the item’s condition and Resources for attached files.',
      ], { screenshot: { file: 'item-information', caption: 'The Item information editor displaying a synthetic pinout table.' }, keywords: 'datasheet formatted rich text specs pinout paste' }),
      guide('labels', 'Generate, print, or scan an SKU and QR label', '/inventory', [
        'Open the item’s Details. If SKU is blank, choose Edit, then Generate SKU or enter your own unique SKU. Save the item.',
        'Find the QR code in Details and choose Print label. Keep the SKU unchanged on items you’ve already labeled.',
        'Choose Scan Item in the header. Allow camera access if requested, scan the label, and open the matching item. Enter the SKU manually if the camera is unavailable.',
      ], { screenshot: { file: 'scan', caption: 'The Scan Item dialog from the demo workspace.' }, keywords: 'barcode qr code label camera' }),
      guide('stock-movements', 'Receive, issue, return, transfer, or adjust stock', '/inventory', [
        'Open the item and select Movements. Choose the movement that matches what happened, such as Receive, Checkout, Return, Consume, Transfer, or Adjust.',
        'Enter the quantity and any required project, recipient, location, or reason. For an adjustment, verify whether the form asks for the resulting physical count.',
        'Review the selected item and movement before saving. Open the movement history and compare the before and after quantities with your physical count.',
        'For checked-out stock, use the custody actions on the recorded checkout to return or settle the quantity. Record a transfer with the actual destination.',
      ], { keywords: 'checkout check out issue custody recipient on hand quantity' }),
      guide('asset-care', 'Schedule maintenance and calibration', '/inventory', [
        'Open the equipment or tool and use Edit to record its asset identifiers, next maintenance and calibration dates, and intervals. Save Details.',
        'Open the Maintenance tab to create or review maintenance work. Enter the work type, schedule, status, and notes as the form requires.',
        'After work is completed, record the result in Maintenance or use Mark Maintenance Done from Details when available. Check the next due date.',
        'Open Laboratory → Operations → Maintenance to review equipment and calibration due across the lab.',
      ]),
      guide('salvage', 'Record recovered parts and verify their condition', '/inventory', [
        'Open the salvage workflow for the source item in Inventory. Select the source stock or custody record if the recovery is tied to one.',
        'Record the source quantity and add each recovered output with its name, quantity, unit, and recovery type. Review the source deduction and output inventory together before saving.',
        'Open the resulting recovery for inspection. Record the condition and any repair or verification notes before approval.',
        'Release the recovered stock only after inspection allows it. Check the recovery history and item balances.',
      ], { keywords: 'salvage disassembly recycled recover repair inspection release' }),
      guide('inventory-history', 'Inspect an item’s history and linked purchases', '/inventory', [
        'Open Inventory and select the item.',
        'Use History to review recorded field and assignment changes. Use Movements to see physical stock changes and custody records.',
        'Use Transactions to review costs tied to the item. Choose Log Transaction to enter a new financial record with the item already selected.',
        'Use linked projects or records to follow the evidence behind a change. Refresh after reconnecting if an expected event is missing.',
      ]),
    ],
  },
  {
    title: 'Excel and bulk purchases',
    guides: [
      guide('inventory-excel', 'Create or update inventory with Excel', '/inventory', [
        'Open Inventory → Import Excel and download the template. To change existing records, start with the Inventory Excel export so you have their LabOS IDs.',
        'Fill the Inventory sheet. Leave LabOS ID blank for a new item and retain the existing ID for an update. Choose Type, Status, or Unit from a dropdown where available.',
        'Enter dates as YYYY-MM-DD. Check initial and current quantities, and leave the workbook headers intact. A blank SKU on a new item can be generated at import.',
        'Save as .xlsx, choose the workbook in LabOS, and validate it. Inspect which rows will create or update items and resolve every reported error.',
        'Choose Import once the preview is correct. Open an affected item to confirm the result. Stock changes require the relevant adjustment permission.',
      ], { keywords: 'xlsx spreadsheet component dropdown SKU inventory snapshot' }),
      guide('bulk-purchase', 'Receive stock and log expenses with a Bulk Purchase workbook', '/inventory', [
        'Open Inventory → Bulk purchase and download the Purchases template. Use one row for each received line.',
        'Fill Purchase Date and Quantity. Identify an existing item by LabOS ID, SKU, or an unambiguous name. For a new item, enter Item Name and Type.',
        'Enter Unit Cost and line Tax where applicable. Use a shared Purchase Reference for lines on one receipt only if their date, supplier, invoice, project, and currency agree.',
        'Save and choose the .xlsx file. Validate it, review the item creations, quantities, batches, and expenses, and correct any reported errors before import.',
        'Import the workbook once. Verify the received stock in Inventory and the resulting purchase in Financials before retrying an import.',
      ]),
      guide('finance-excel', 'Correct or import financial transactions in Excel', '/financials', [
        'Open Financials → Export Excel to edit existing records, or choose Import Excel and download a template to enter new ones.',
        'Work in the Transactions sheet. Keep Transaction ID on an update and leave it blank on a new row. For a date correction, change Date to the intended YYYY-MM-DD value.',
        'Choose Direction and Type and check that the type matches the direction. Keep the applicable item, project, funding source, and budget IDs.',
        'Save the .xlsx file, choose it in Import Excel, and select Validate. Confirm the Create and Update counts, then select Import.',
        'Check Ledger and adjust the date filters to include the corrected dates. If the desktop queues the change while offline, sync after reconnecting.',
      ], { screenshot: { file: 'excel', caption: 'Financials Excel workflow with the workbook picker and the Validate and Import actions.' }, keywords: 'date change expense failed import workbook' }),
    ],
  },
  {
    title: 'Financials and suppliers',
    guides: [
      guide('log-transaction', 'Log income or an expense', '/financials', [
        'Open Financials → Log Transaction. Choose Income or Expense, then select the type and enter the amount and date.',
        'For a purchase, choose a saved supplier or enter a one-off vendor. For income that requires a funding source, pick the saved source or create one if you have permission.',
        'Choose related items, projects, or a budget period where appropriate. Add a description or notes for context.',
        'Save, then open Ledger and check the amount, direction, date, and links.',
      ], { screenshot: { file: 'transaction', caption: 'The Log Transaction form with direction, type, amount, date, and purchase supplier fields.' } }),
      guide('ledger', 'Filter the ledger and link a purchase supplier', '/financials/ledger', [
        'Open Financials → Ledger. Set the date range and use the direction and budget filters to find the transaction.',
        'For a purchase with vendor text, select Link supplier or Review supplier link. Pick the intended supplier and save the link after checking the date, amount, and original vendor.',
        'For a local copy of the filtered ledger, use its CSV export action. Use Financials → Export Excel for a workbook meant for editing and reimport.',
      ]),
      guide('suppliers', 'Create and edit a supplier or vendor contact', '/operations', [
        'Open Laboratory → Operations → Suppliers and choose Add supplier. In a purchase form, you can also use Add supplier beside the picker.',
        'Enter the supplier name. Add a contact person, email, phone, website, or notes, then choose Save supplier.',
        'Select the supplier in your purchase form. To update contact information later, choose Edit beside the supplier in Operations or use Edit supplier beside the selected supplier in the picker.',
        'Click a supplier’s name in Operations to read its details and inspect linked inventory.',
      ], { screenshot: { file: 'suppliers', caption: 'The Suppliers tab in Laboratory Operations with a synthetic supplier contact.' } }),
      guide('funding', 'Create and edit a funding source', '/financials/budgets', [
        'Open Financials → Budgets and find Funding Sources. Choose Add Source and enter the name and type.',
        'Add contact details and notes, then save. Select that source when logging related income.',
        'To correct a source, choose Edit on its row. Open its name to view its contact details and linked contribution history.',
      ], { screenshot: { file: 'funding', caption: 'The Funding Sources list and its Add Source action in Financials.' }, keywords: 'donor investor grant fund contact income source contributed' }),
      guide('budgets', 'Create a budget period and review project spend', '/financials/budgets', [
        'Open Financials → Budgets, choose Add Lab Budget, and fill in the label, start and end dates, and amount.',
        'Select the relevant budget period on a transaction when the form offers it. Check that the transaction falls within the selected period.',
        'Open Financials → Project Finance to compare project allocations and recorded spending. Drill into the ledger or project to verify what contributed to a total.',
      ]),
    ],
  },
  {
    title: 'Projects and experiments',
    guides: [
      guide('new-project', 'Create a project and request approval', '/projects', [
        'Open Projects → Add Project. Enter the project name, purpose, and any dates or priority you already know. Save the project.',
        'Open the project’s Overview. Add its plan, tasks, experiments, and required resources while it is in planning.',
        'Use the project review panel to submit the plan for approval when it is ready. Review its current status and any reviewer feedback there.',
        'If you’re an authorized reviewer, open the submitted plan, review the current revision, and choose the appropriate decision. After a request for changes, revise the plan and submit it again.',
      ], { screenshot: { file: 'projects', caption: 'The Projects register with a synthetic project and the Add Project action.' }, keywords: 'create admin pending planning approve review' }),
      guide('project-tasks', 'Assign tasks and follow progress', '/projects', [
        'Open the project and select Tasks → Add task. Enter a title, description, due date, priority, and assignee as needed.',
        'Open the saved task to change its status. Link related experiments or resources so teammates can find the evidence.',
        'Review upcoming or overdue work from the project or Dashboard. Check Activity for the record of changes.',
      ]),
      guide('experiments', 'Plan an experiment and record results', '/projects', [
        'Open a project → Experiments and add an experiment. Describe the objective, method, and status using the fields shown.',
        'Open the experiment. Record measurements with their units and add observations with enough context to interpret them.',
        'Attach supporting resources and link the experiment to its task if appropriate. Review the entries before marking the experiment complete.',
        'Use the repeat action if you need a separate repeat run. Open the new run and record its own measurements and observations.',
      ], { keywords: 'experiment measurement observation repeat data results' }),
      guide('project-materials', 'Plan materials, alternatives, and stock reservations', '/projects', [
        'Open the project’s Inventory tab. Add items to the bill of materials and enter the required quantity and unit for each line.',
        'Add alternatives where the project can use a substitute. Use resource requirements to record anything the lab still needs to obtain.',
        'Request a reservation when the project needs stock set aside. Check the request state and the approved quantity before issuing stock.',
        'If you have authority to fulfill it, select the approved reservation and record the actual issued quantity. Review remaining stock and any outstanding requirement.',
      ], { keywords: 'BOM bill of materials alternative requirement reserve reservation fulfill' }),
      guide('project-team', 'Share a project and review activity', '/projects', [
        'Open the project and select Team. Use the member controls to add authorized teammates and select their project role.',
        'Review the project’s visibility in its settings if you need to control who can see it. Confirm the intended members can open the project.',
        'Use Activity for the project timeline and Discussion for project messages. Open Knowledge to review linked notes, resources, or findings.',
      ]),
      guide('canvas', 'Build a canvas with blocks and directed connectors', '/projects', [
        'Open a project → Canvas. Choose Add block and select the kind of content to add. Drag its header to position it and use the resize handle where available.',
        'Choose Connect, start from the source block, then pick the destination block. Use the connector controls to pick a direction and add a label if needed.',
        'Repeat the connection for another relationship between the same blocks. Select the exact line to inspect or remove that connector.',
        'Choose Done connecting to return to normal editing. Reopen the Canvas to check that the positions and connections saved. Widen the workspace or close the assistant if you need more room.',
      ], { screenshot: { file: 'canvas', caption: 'Two demo project blocks connected by a labeled, directional arrow.' }, keywords: 'diagram connectors arrow block drag canvas map direction' }),
    ],
  },
  {
    title: 'Notebook and knowledge',
    guides: [
      guide('notebook', 'Write and format a notebook entry', '/notebook', [
        'Open Notebook and choose the new-note action. Enter a title and place the cursor in the body editor.',
        'Type or paste your content. Use the toolbar for headings, lists, tables, checklists, links, and other formatting. Paste an image or insert a resource when the editor offers that action.',
        'Add tags and choose a project if the note belongs in a project workspace. Save and check the status shown beside the editor controls.',
        'Reopen the note from the list. Use Read to review the result and History or revisions to inspect earlier saved versions.',
      ], { screenshot: { file: 'notebook', caption: 'A synthetic bench checklist open in the rich Notebook editor.' }, keywords: 'rich text clipboard image table undo markdown note revision' }),
      guide('note-history', 'Review, read aloud, and recover a note revision', '/notebook', [
        'Open a saved note. Switch to Read when you want to review it without changing the draft.',
        'Use the read-aloud or speech action when offered. Use Settings → Reading & viewer to change the default system voice and reading speed.',
        'Open the note’s revision panel and select a version to inspect. Confirm the title and content before restoring it.',
        'Review the restored note and save any follow-up changes. To find it again, use Notebook filters, tags, or global Search.',
      ]),
      guide('knowledge', 'Record findings, results, and relationships', '/knowledge', [
        'Open Knowledge and choose the relevant list for findings, results, or relationships.',
        'Create an entry with a descriptive title and a clear observation or result. Link its project, experiment, item, note, or resource where the form allows.',
        'Use relationships to connect supporting or related records. Open the linked record to check it resolves to the evidence you intended.',
        'Review related entries from the project’s Knowledge tab or search across the lab from the full Search page.',
      ]),
    ],
  },
  {
    title: 'Resources and downloads',
    guides: [
      guide('add-resource', 'Upload files, organize folders, or add a link', '/resources', [
        'Open Resources. Choose New folder to organize a group of files. Open the folder if it should be the destination.',
        'Choose Upload files, Upload folder, or drop files and folders onto the upload area. Review the selected files, links to lab records, and destination before confirming.',
        'For a website or online reference, choose Add Link, enter the address and name, and save. Use New document when you want to start a file from LabOS.',
        'Find the resource by search, type, project, attachment, or availability. Open it to check the saved details or follow the link.',
      ], { screenshot: { file: 'resources', caption: 'Resources in Demo Lab, showing the upload, folder, document, and link controls.' }, keywords: 'library upload drop file folder url' }),
      guide('resource-organization', 'Attach, move, and organize existing resources', '/resources', [
        'Open Resources and select a file or use the checkboxes for several resources. Use the attachment filters to find records linked to a project, item, or note.',
        'Choose Attach selected or the resource’s attachment action. Choose the destination record and review the selection before saving.',
        'When moving or reorganizing folder contents, check the reviewed destination and the affected descendants before confirming. Refresh the folder after the action finishes.',
        'Open the destination project, item, or note and verify the correct resource appears there.',
      ]),
      guide('resource-viewer', 'Open, read, or edit a document', '/resources', [
        'Select the resource. Check whether the file is on this PC or available online, then use the available open or download action.',
        'In the viewer, use the document controls for pages, zoom, fit, or search where supported. Use the original source option when you intend to open an online original.',
        'For a supported editable document, choose Edit and use the available editor. When LabOS offers an edit copy, create the copy before changing it.',
        'Save and reopen the edited resource to verify the version. If it is unavailable offline, obtain a verified local file copy before trying again.',
      ], { keywords: 'pdf Word docx markdown file viewer edit copy original read aloud' }),
      guide('word-markdown', 'Create and edit a Word or Markdown document', '/resources', [
        'In Resources, open New document and select Word document or Markdown. To revise an existing file, open it and choose its edit action.',
        'For a new file, enter a document name in the editor header. Add the content. In Word, use the toolbar to format text and insert tables, images, or links.',
        'Choose Save, or press Ctrl+S (Command+S on Mac). Find the document in Resources and reopen it to check the saved result.',
      ], { keywords: 'docx md rich text new document edit resources' }),
      guide('pdf-annotations', 'Annotate and arrange PDF pages', '/resources', [
        'Open a PDF from Resources and choose the edit action when available. Use the page controls to find the page you want.',
        'Select the text or highlight tool. Click on the page to place text, or drag over the area to highlight. Use the style controls for size, color, and line width.',
        'Use the Pages menu to add, move, rotate, or remove a page. Check the order and layout, then choose Save and reopen the PDF to verify it.',
      ], { keywords: 'pdf rotate highlight annotate fill page arrange' }),
      guide('resource-copies', 'Remove a file copy from this PC and restore it', '/resources', [
        'Open Resources and locate the file. Check its availability before changing anything.',
        'Open the delete options and choose Remove from this device when available. Read the confirmation before accepting.',
        'To retrieve the file again, show online resources if they are hidden, reconnect, and use the cloud or download action. Wait for the local copy to become available.',
        'Use Settings → Storage to control whether resources removed from this PC appear in your library. For a shared deletion, verify that you intend to remove the lab resource before confirming.',
      ], { keywords: 'delete from me bin cloud remove from pc online only hide restore' }),
      guide('resource-access', 'Set resource visibility and review access', '/resources', [
        'Open the resource’s details and find its visibility or access controls.',
        'Check the parent folder or linked project before changing who can see the resource. Select the intended visibility or add an explicit grant if the option is offered.',
        'Save and review the resulting access settings. Confirm the recipient can open the resource from an authorized account.',
      ]),
      guide('media-downloads', 'Queue, schedule, and retrieve a media download', '/downloads', [
        'Save a supported media link in Resources, then find it under Downloads → Awaiting schedule.',
        'Choose a video quality or Audio only (MP3). Set an optional schedule, queue the download, and follow its progress in Downloads.',
        'For a completed audio download, choose Move to Music in History. LabOS adds a copy to the Music library on this PC and keeps the shared download available.',
        'To save a separate file, open the resource, verify its local copy is available, and use Download to this device.',
      ], { keywords: 'video media audio sound mp3 music queue schedule yt online offline local files' }),
    ],
  },
  {
    title: 'Assistant and engineering tools',
    guides: [
      guide('assistant', 'Ask the Lab Assistant and choose its context', '/assistant', [
        'Open Lab Assistant using the robot icon on the right, or open its full workspace. Use a suggested prompt, select More ideas, or type your own question.',
        'Leave context off for a general question. When you want help with lab records, open the context control and choose the relevant authorized scope.',
        'Send the prompt and review the answer and any record links. Open the linked records to verify details before relying on an answer.',
        'Use conversation history when you need an earlier exchange. AI requests require the configured service and a working connection.',
      ], { screenshot: { file: 'assistant', caption: 'The Lab Assistant with rotating prompts and the context control.' }, keywords: 'AI suggested prompts more ideas chat context' }),
      guide('assistant-plan', 'Turn an assistant plan into a reviewed project draft', '/assistant', [
        'Tell the assistant the intended outcome and ask it to draft the project, tasks, experiments, or other supported work.',
        'Open Drafts or the proposal review. Read each proposed change and correct the details before accepting.',
        'Approve the proposal only after checking its intended records. Open Projects to verify the resulting project, then follow its normal planning and approval workflow.',
        'If it is pending review, check the project’s review panel for the next step. Where admin approval is required, wait for the authorized reviewer’s decision.',
      ], { keywords: 'agent accept approval draft proposal create project admin' }),
      guide('assistant-config', 'Configure an AI provider', '/settings', [
        'With the appropriate administrator role, open Settings → AI & Models while connected.',
        'Choose the cloud or server-local provider and enter its connection and model settings. Save the profile while disabled, then test the saved connection.',
        'Enable the tested profile, assign it to the intended capabilities, and save again.',
        'Check the reported provider status and try a general prompt in Lab Assistant. Review errors in the settings panel if the request fails.',
      ]),
      guide('engineering', 'Use the calculator and engineering tools', undefined, [
        'Select the calculator icon on the right activity rail to open Engineering Tools.',
        'Pick the calculator or calculation tool that matches your task. Enter the formula or inputs and confirm their units before calculating.',
        'Review the result and units. Save a meaningful calculation or test entry where the tool offers that action, then reopen it from its history.',
        'Use the panel controls to minimize, restore, or close the tool while you work elsewhere.',
      ], { screenshot: { file: 'engineering', caption: 'Engineering Tools opened from the workspace rail.' }, keywords: 'calculator formula engineering test calculations units' }),
    ],
  },
  {
    title: 'Reports, alerts, and administration',
    guides: [
      guide('reports', 'Read, export, or print reports', '/reports', [
        'Open Reports and refresh when you need the latest available data.',
        'Check whether the report is from a local snapshot, partial, or unavailable before interpreting the totals. Review the project, stock, finance, and activity sections your role can see.',
        'Select Export CSV or Print for the available report. Check the reporting range and access context before sharing the result.',
      ], { screenshot: { file: 'reports', caption: 'The Reports page with Refresh, Print, and Export CSV controls.' }, keywords: 'analytics CSV print report inventory numbers' }),
      guide('operations', 'Review lab operations and intelligence', '/operations', [
        'Open Laboratory → Operations. Review the inventory, low-stock items, equipment, maintenance, and project requirements.',
        'Open the relevant tab, then select the item, project, or contact to act on it. Use locations and supplier details to find related records.',
        'Open Laboratory → Intelligence for a lab-wide summary. Check the availability notices before treating missing sections as zero.',
      ]),
      guide('collaboration', 'Check notifications and lab activity', '/collaboration', [
        'Open Collaboration or the notification bell in the workspace header. Review unread alerts and recent activity.',
        'Open a notification to follow its linked item, project, or task. Mark it read once you’ve reviewed it.',
        'Refresh after reconnecting if the page shows an older local snapshot.',
      ]),
      guide('automation', 'Review due work and generate notifications', '/automation', [
        'Open Automation. Review the available maintenance, calibration, and overdue-task candidates.',
        'Open the affected records to correct their status or date if the captured data is out of date.',
        'Use the notification generation action if you have permission, then check Collaboration or the notification bell for the resulting alerts.',
      ]),
      guide('users', 'Create accounts and review permissions', '/users', [
        'Sign in with an administrator account and open Users. Choose Add user and enter the account details required by your lab.',
        'Choose the appropriate lab role. To change an existing account, open its row and use the role, permissions, password, or account-status controls available to you.',
        'Review permission changes before saving and refresh the account’s effective permissions. Project and resource access may also depend on the relevant membership or grant.',
        'Use the authorized password or recovery flow if the user cannot sign in. Have them reconnect to refresh their access when needed.',
      ]),
    ],
  },
  {
    title: 'Settings, storage, and music',
    guides: [
      guide('lab-name', 'Change the lab name on this PC or for everyone', '/settings', [
        'Open your account menu → Settings → Laboratory as an administrator.',
        'In the desktop app, enter a name in Lab name on this PC and choose Save on this PC. That name works offline and appears on this PC.',
        'To change what the lab shares, connect to the server, edit Shared lab name, and choose Save shared name.',
        'Choose Use shared name to display the lab’s shared name on this PC.',
      ], { screenshot: { file: 'settings', caption: 'The Laboratory settings panel in a browser demo. The desktop app also offers Lab name on this PC.' }, keywords: 'rename lab workspace app name display local offline' }),
      guide('personal-settings', 'Update your profile, appearance, reading, and password', '/settings', [
        'Open your account menu → Settings. Under Profile, update the display name or email and choose Save profile.',
        'Under Appearance, choose a light or dark mode, accent, and background. You can also toggle light or dark from the account menu.',
        'Under Reading & viewer, choose the voice, reading speed, and viewer defaults you prefer.',
        'Under Security, enter the current and new password according to the form. Connect to the server if the action requires central account access.',
      ], { keywords: 'theme color dark mode speech reading profile password' }),
      guide('storage-recovery', 'Check storage, make a backup, or restore a workspace', '/settings', [
        'Open Settings → Storage to see the file copy and space information available to this PC or account.',
        'Review local file copies and any storage retention controls before changing them. When a recovery or backup action is available, follow its destination and recovery-secret prompts.',
        'Keep the backup and its recovery information somewhere accessible outside the active workspace. Use Recovery to review backups and select the one that matches the workspace you intend to restore.',
        'Follow the restore review and restart or re-sign-in prompts. Check the recovered records and pending work before continuing.',
      ], { keywords: 'recovery backup restore package encrypted archive retention disk' }),
      guide('sessions', 'Set future sign-in and offline session limits', '/settings', [
        'Sign in online as an administrator and open Settings → Sessions.',
        'Review the online lifetime and the offline limits for privileged and regular accounts. Enter the intended values and save the policy.',
        'Have users sign in anew for updated limits to take effect. Reconnecting or refreshing an existing session does not extend its offline validity.',
      ]),
      guide('music', 'Import music and manage a queue or playlist', '/daily-use', [
        'Open the music note on the right rail for the player, or open Media Manager to work with local media.',
        'Use the library’s file or folder import. Review the files before importing and select the tracks you want to play.',
        'Open a queue or playlist, add tracks, and drag them or use the move controls to order them. Use the queue menu to rename, clear, or delete it.',
        'Play, pause, or minimize the player while working. Music library and queue changes are stored on this device.',
      ], { keywords: 'music media player playlist queue shuffle song audio folder' }),
    ],
  },
];

export const supportGuides = supportTopics.flatMap(topic => topic.guides);
