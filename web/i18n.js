/**
 * Git Graph for OpenIDEA - UI strings.
 *
 * English is the default; Korean ships alongside it. `?lang=ko` forces a
 * language, otherwise the IDE/browser locale decides and the user's choice is
 * kept in the same localStorage prefs the rest of the view uses.
 */
(function () {
  'use strict';

  const EN = {
    'app.name': 'Git Graph',

    'ui.toggleSidebar': 'Toggle sidebar',
    'ui.headBranch': 'Current HEAD branch',
    'ui.openWorkingCopy': 'Open Working Copy',
    'ui.operation': 'Git operation in progress',
    'ui.abort': 'Abort',
    'ui.commitView': 'Working Copy / commit view',
    'ui.fetch': 'git fetch --all --prune --tags',
    'ui.pull': 'Pull the current branch',
    'ui.push': 'Push the current branch',
    'ui.newBranch': 'Create a branch at HEAD',
    'ui.merge': 'Merge a branch',
    'ui.stash': 'Stash the current changes',
    'ui.newTag': 'Create a tag at HEAD',
    'ui.refresh': 'Refresh (R)',
    'ui.repoNav': 'Repository navigation',
    'ui.history': 'Commit history',
    'ui.branchFilter': 'Branch filter',
    'ui.allBranches': 'All branches',
    'ui.order': 'Graph ordering',
    'ui.orderDate': 'Date order',
    'ui.orderTopo': 'Topological order',
    'ui.limit': 'Commits to load',
    'ui.search': 'Search commits, hashes, authors, branches...',
    'ui.clearCompare': 'Clear comparison',
    'ui.hint': 'Double-click: check out a branch or commit - Ctrl/Cmd+click: compare two commits',
    'ui.colGraph': 'Graph',
    'ui.colDesc': 'Description and branches',
    'ui.colDate': 'Date',
    'ui.colAuthor': 'Author',
    'ui.colHash': 'Commit',
    'ui.commitList': 'Commit list',
    'ui.detail': 'Commit details',
    'ui.copyHash': 'Copy hash',
    'ui.close': 'Close',
    'ui.closeDetail': 'Close details',
    'ui.changedFiles': 'Changed files',
    'ui.workingCopy': 'Working Copy',
    'ui.conflicted': 'Conflicted files',
    'ui.staged': 'Staged files',
    'ui.unstaged': 'Unstaged files',
    'ui.unstageAll': 'Unstage all',
    'ui.stageAll': 'Stage all',
    'ui.commitPlaceholder': 'Commit message (Ctrl+Enter commits)...',
    'ui.amend': 'Amend last commit',
    'ui.pushAfter': 'Push after commit',
    'ui.saveStash': 'Save stash',
    'ui.commit': 'Commit',
    'ui.cancel': 'Cancel',
    'ui.ok': 'OK',
    'ui.language': 'Language',

    'status.previewUnavailable': 'This preview is not connected to a Git repository.',
    'status.loading': 'Reading the repository...',
    'status.emptyRepo': 'This repository has no commits yet. The graph appears with the first commit.',
    'status.none': 'No repository',
    'status.detached': '{hash} (detached)',
    'status.dirty': '{count} changed',
    'status.dirtyTitle': '{count} uncommitted files - open Working Copy',
    'status.opRunning': '{op} in progress',

    'err.unknown': 'Something went wrong.',
    'err.graphData': 'The graph data did not arrive.',
    'err.renderer': 'The graph renderer failed to load.',
    'err.parentOutsideGraph': 'That parent commit is outside the loaded graph range.',

    'common.none': 'None',
    'common.noMessage': '(no message)',
    'common.confirm': 'OK',

    'filter.local': 'Local branches',
    'filter.remote': 'Remote branches',
    'graph.empty': 'No commits to show.',
    'badge.remotes': 'Remotes: {names}',

    'wip.subject': 'Uncommitted changes ({count})',
    'wip.open': 'Open Working Copy',
    'wip.stageAll': 'Stage all',
    'wip.unstageAll': 'Unstage all',
    'wip.stash': 'Stash changes...',
    'wip.reset': 'Reset changes...',
    'wip.clean': 'Clean untracked files...',

    'compare.title': 'Comparing two commits',
    'compare.base': 'Compare base: {label}',
    'compare.files': 'Comparison files',
    'compare.noDiff': 'No differences between the two commits.',
    'compare.pickSecond': 'Base commit selected - Ctrl/Cmd+click another commit.',

    'detail.parents': 'Parent:',
    'detail.parentsMerge': 'Parents (merge):',
    'detail.noFiles': 'No changed files.',

    'wc.noConflicts': 'No conflicted files.',
    'wc.noChanges': 'No changed files.',
    'wc.resolved': 'Resolved',
    'wc.resolvedTitle': 'Mark resolved and stage (git add)',
    'wc.unstageTitle': 'Unstage',
    'wc.stageTitle': 'Stage (git add)',
    'wc.discardTitle': 'Discard changes',
    'wc.discardTitleUntracked': 'Delete file',

    'action.stage': 'Stage',
    'action.unstage': 'Unstage',
    'action.discard': 'Discard',
    'action.delete': 'Delete',
    'action.revert': 'Revert',
    'action.create': 'Create',
    'action.rename': 'Rename',
    'action.merge': 'Merge',
    'action.rebase': 'Rebase',
    'action.reset': 'Reset',
    'action.clean': 'Clean',
    'action.save': 'Save',

    'menu.viewDiff': 'View diff',
    'menu.resetFileToRevision': 'Reset file to this revision...',
    'menu.copyPath': 'Copy path',
    'menu.checkout': 'Check out {name}',
    'menu.mergeIntoCurrent': 'Merge {name} into current branch',
    'menu.rebaseOnto': 'Rebase current branch onto {name}',
    'menu.pullCurrent': 'Pull (current branch)',
    'menu.pushCurrent': 'Push (current branch)',
    'menu.renameBranch': 'Rename...',
    'menu.deleteBranch': 'Delete {name}',
    'menu.copyBranchName': 'Copy branch name',
    'menu.checkoutTracking': 'Check out {name} (local tracking branch)',
    'menu.fetchFastForward': 'Fetch {name} and fast-forward',
    'menu.pullIntoCurrent': 'Pull {name} into current branch',
    'menu.deleteRemoteBranch': 'Delete remote branch...',
    'menu.checkoutDetached': 'Check out {name} (detached)',
    'menu.pushTag': 'Push tag (origin)',
    'menu.deleteTag': 'Delete tag...',
    'menu.copyTagName': 'Copy tag name',
    'menu.checkoutCommit': 'Check out this commit (detached)',
    'menu.newBranchHere': 'New branch here...',
    'menu.newTagHere': 'New tag here...',
    'menu.mergeCommit': 'Merge this commit into current branch',
    'menu.rebaseOntoCommit': 'Rebase current branch onto this commit',
    'menu.compareWith': 'Compare with this commit',
    'menu.copyCommitHash': 'Copy commit hash',
    'menu.copyCommitMessage': 'Copy commit message',
    'menu.markResolved': 'Mark resolved (stage)',
    'menu.stashApply': 'Apply stash',
    'menu.stashPop': 'Pop stash',
    'menu.stashBranch': 'New branch from stash...',
    'menu.stashDrop': 'Drop stash',
    'menu.copyStashName': 'Copy stash name',
    'menu.copyStashHash': 'Copy stash hash',

    'modal.resetFile.title': 'Reset file',
    'modal.resetFile.body': 'Overwrite "{path}" with its content at {hash}. Uncommitted changes to the file are lost.',
    'modal.stashBranch.title': 'New branch from stash',
    'modal.stashBranch.body': 'Create and check out a new branch carrying the changes of {selector}.',
    'modal.stashDrop.title': 'Drop stash',
    'modal.stashDrop.body': 'Drop {selector}. This cannot be undone.',
    'modal.resetChanges.title': 'Reset changes',
    'modal.resetChanges.body': 'Reset to HEAD. Hard also discards every uncommitted change.',
    'modal.cleanUntracked.title': 'Clean untracked files',
    'modal.cleanUntracked.body': 'Delete untracked files. This cannot be undone.',
    'modal.cleanUntracked.directories': 'Also delete untracked directories',
    'modal.merge.title': 'Merge branch',
    'modal.merge.source': 'Merge source',
    'modal.merge.noFf': 'Always create a merge commit (--no-ff)',
    'modal.merge.squash': 'Squash merge (--squash)',
    'modal.merge.target': 'Branch to merge',
    'modal.rebase.title': 'Rebase',
    'modal.rebase.body': 'Replay the current branch commits on top of "{target}". A conflict stops the operation.',
    'modal.newBranch.title': 'New branch',
    'modal.newBranch.name': 'Branch name',
    'modal.newBranch.start': 'Start point',
    'modal.newBranch.checkout': 'Check out after creating',
    'modal.renameBranch.title': 'Rename branch',
    'modal.renameBranch.name': 'New name',
    'modal.deleteBranch.title': 'Delete branch',
    'modal.deleteBranch.body': 'Delete the local branch "{name}".',
    'modal.deleteBranch.force': 'Force delete even with unmerged commits (-D)',
    'modal.deleteRemoteBranch.title': 'Delete remote branch',
    'modal.deleteRemoteBranch.body': 'Delete the remote branch "{name}". This cannot be undone.',
    'modal.newTag.title': 'New tag',
    'modal.newTag.name': 'Tag name',
    'modal.newTag.hash': 'Target commit',
    'modal.newTag.message': 'Message (empty creates a lightweight tag)',
    'modal.deleteTag.title': 'Delete tag',
    'modal.deleteTag.body': 'Delete the tag "{name}".',
    'modal.deleteTag.remote': 'Also delete the tag on origin',
    'modal.resetCommit.mode': 'Mode',
    'modal.resetCommit.soft': 'Soft - keep changes staged',
    'modal.resetCommit.mixed': 'Mixed - keep changes unstaged',
    'modal.resetCommit.hard': 'Hard - discard every change',
    'modal.resetCommit.hardWarn': 'A hard reset discards every uncommitted change.',
    'modal.discard.title': 'Discard changes',
    'modal.discard.titleUntracked': 'Delete file',
    'modal.discard.bodyUntracked': 'Delete the untracked file "{path}".',
    'modal.discard.body': 'Discard the uncommitted changes of "{path}". This cannot be undone.',
    'modal.stashSave.title': 'Save stash',
    'modal.stashSave.message': 'Message (optional)',
    'modal.stashSave.untracked': 'Include untracked files (-u)',
    'modal.abort.title': 'Abort operation',
    'modal.abort.body': 'Abort the {op} and restore the previous state.',
    'modal.resetMode.mixed': 'Mixed - keep the working tree, reset only the index',
    'modal.resetMode.hard': 'Hard - discard every change',

    'toast.done': 'Done.',
    'toast.failed': 'The operation did not finish.',
    'toast.alreadyOnBranch': 'Already on branch {name}.',
    'toast.needBranchName': 'Enter a branch name.',
    'toast.needNewName': 'Enter a new name.',
    'toast.needTagName': 'Enter a tag name.',
    'toast.needMessage': 'Enter a commit message.',
    'toast.nothingStaged': 'Nothing is staged. Stage your changes first.',
    'toast.alreadyAtHead': 'HEAD already points at this commit.',
    'toast.noBranchToMerge': 'There is no other branch to merge.',
  };

  const KO = {
    'app.name': 'Git Graph',

    'ui.toggleSidebar': '사이드바 열기/닫기',
    'ui.headBranch': '현재 HEAD 브랜치',
    'ui.openWorkingCopy': 'Working Copy로 이동',
    'ui.operation': '진행 중인 Git 작업',
    'ui.abort': '중단',
    'ui.commitView': 'Working Copy / 커밋 화면',
    'ui.fetch': 'git fetch --all --prune --tags',
    'ui.pull': '현재 브랜치 Pull',
    'ui.push': '현재 브랜치 Push',
    'ui.newBranch': 'HEAD에서 새 브랜치 만들기',
    'ui.merge': '브랜치 병합',
    'ui.stash': '현재 변경 사항 스태시 저장',
    'ui.newTag': 'HEAD에 태그 만들기',
    'ui.refresh': '새로고침 (R)',
    'ui.repoNav': '저장소 탐색',
    'ui.history': '커밋 히스토리',
    'ui.branchFilter': '브랜치 필터',
    'ui.allBranches': '모든 브랜치',
    'ui.order': '그래프 정렬 방식',
    'ui.orderDate': '날짜순',
    'ui.orderTopo': '토폴로지순',
    'ui.limit': '불러올 커밋 수',
    'ui.search': '커밋·해시·작성자·브랜치 검색...',
    'ui.clearCompare': '비교 해제',
    'ui.hint': '더블클릭: 브랜치/커밋 체크아웃 · Ctrl/Cmd+클릭: 두 커밋 비교',
    'ui.colGraph': '그래프',
    'ui.colDesc': '설명 및 브랜치',
    'ui.colDate': '날짜',
    'ui.colAuthor': '작성자',
    'ui.colHash': '커밋',
    'ui.commitList': '커밋 목록',
    'ui.detail': '커밋 상세',
    'ui.copyHash': '해시 복사',
    'ui.close': '닫기',
    'ui.closeDetail': '상세 닫기',
    'ui.changedFiles': '변경된 파일',
    'ui.workingCopy': 'Working Copy',
    'ui.conflicted': '충돌 파일 (Conflicted)',
    'ui.staged': '스테이징된 파일 (Staged)',
    'ui.unstaged': '변경된 파일 (Unstaged)',
    'ui.unstageAll': '모두 해제',
    'ui.stageAll': '모두 스테이징',
    'ui.commitPlaceholder': '커밋 메시지를 입력하세요 (Ctrl+Enter로 커밋)...',
    'ui.amend': '이전 커밋 수정 (Amend)',
    'ui.pushAfter': '커밋 후 Push',
    'ui.saveStash': '스태시 저장',
    'ui.commit': '커밋',
    'ui.cancel': '취소',
    'ui.ok': '확인',
    'ui.language': '언어',

    'status.previewUnavailable': '이 미리보기에서는 Git 저장소에 연결할 수 없습니다.',
    'status.loading': '저장소를 읽는 중입니다…',
    'status.emptyRepo': '이 저장소에는 아직 커밋이 없습니다. 첫 커밋을 만들면 그래프가 나타납니다.',
    'status.none': '저장소 없음',
    'status.detached': '{hash} (detached)',
    'status.dirty': '{count} 변경',
    'status.dirtyTitle': '커밋되지 않은 파일 {count}개 — Working Copy 열기',
    'status.opRunning': '{op} 진행 중',

    'err.unknown': '알 수 없는 오류가 발생했습니다.',
    'err.graphData': '그래프 데이터를 받지 못했습니다.',
    'err.renderer': '그래프 렌더러를 불러오지 못했습니다.',
    'err.parentOutsideGraph': '그래프 범위에 없는 부모 커밋입니다.',

    'common.none': '없음',
    'common.noMessage': '(메시지 없음)',
    'common.confirm': '확인',

    'filter.local': '로컬 브랜치',
    'filter.remote': '원격 브랜치',
    'graph.empty': '표시할 커밋이 없습니다.',
    'badge.remotes': '원격: {names}',

    'wip.subject': '커밋되지 않은 변경 사항 ({count})',
    'wip.open': 'Working Copy 열기',
    'wip.stageAll': '모두 스테이징',
    'wip.unstageAll': '모두 스테이징 해제',
    'wip.stash': '변경 사항 스태시…',
    'wip.reset': '변경 사항 리셋…',
    'wip.clean': '추적되지 않은 파일 정리…',

    'compare.title': '두 커밋 비교',
    'compare.base': '비교 기준: {label}',
    'compare.files': '비교 결과 파일',
    'compare.noDiff': '두 커밋 사이에 차이가 없습니다.',
    'compare.pickSecond': '비교 기준 커밋 선택됨 — 다른 커밋을 Ctrl/Cmd+클릭하세요.',

    'detail.parents': '부모:',
    'detail.parentsMerge': '부모(머지):',
    'detail.noFiles': '변경된 파일이 없습니다.',

    'wc.noConflicts': '충돌 파일이 없습니다.',
    'wc.noChanges': '변경된 파일이 없습니다.',
    'wc.resolved': '해결됨',
    'wc.resolvedTitle': '충돌 해결 후 스테이징 (git add)',
    'wc.unstageTitle': '스테이징 해제',
    'wc.stageTitle': '스테이징 (git add)',
    'wc.discardTitle': '변경 사항 되돌리기',
    'wc.discardTitleUntracked': '파일 삭제',

    'action.stage': '스테이징',
    'action.unstage': '해제',
    'action.discard': '취소',
    'action.delete': '삭제',
    'action.revert': '되돌리기',
    'action.create': '만들기',
    'action.rename': '변경',
    'action.merge': '병합',
    'action.rebase': '리베이스',
    'action.reset': '리셋',
    'action.clean': '정리',
    'action.save': '저장',

    'menu.viewDiff': 'Diff 보기',
    'menu.resetFileToRevision': '이 리비전으로 파일 되돌리기…',
    'menu.copyPath': '경로 복사',
    'menu.checkout': "'{name}' 체크아웃",
    'menu.mergeIntoCurrent': "'{name}' 현재 브랜치에 병합",
    'menu.rebaseOnto': "현재 브랜치를 '{name}' 위로 리베이스",
    'menu.pullCurrent': 'Pull (현재 브랜치)',
    'menu.pushCurrent': 'Push (현재 브랜치)',
    'menu.renameBranch': '이름 변경…',
    'menu.deleteBranch': "'{name}' 삭제",
    'menu.copyBranchName': '브랜치 이름 복사',
    'menu.checkoutTracking': "'{name}' 체크아웃 (로컬 추적 브랜치)",
    'menu.fetchFastForward': "'{name}' 로 fetch 후 fast-forward",
    'menu.pullIntoCurrent': "'{name}' 현재 브랜치로 Pull",
    'menu.deleteRemoteBranch': '원격 브랜치 삭제…',
    'menu.checkoutDetached': "'{name}' 체크아웃 (detached)",
    'menu.pushTag': '태그 Push (origin)',
    'menu.deleteTag': '태그 삭제…',
    'menu.copyTagName': '태그 이름 복사',
    'menu.checkoutCommit': '이 커밋으로 체크아웃 (detached)',
    'menu.newBranchHere': '여기서 새 브랜치 만들기…',
    'menu.newTagHere': '여기에 태그 만들기…',
    'menu.mergeCommit': '현재 브랜치에 이 커밋 병합',
    'menu.rebaseOntoCommit': '현재 브랜치를 이 커밋 위로 리베이스',
    'menu.compareWith': '이 커밋과 비교',
    'menu.copyCommitHash': '커밋 해시 복사',
    'menu.copyCommitMessage': '커밋 메시지 복사',
    'menu.markResolved': '해결됨으로 표시 (스테이징)',
    'menu.stashApply': '스태시 적용 (Apply)',
    'menu.stashPop': '스태시 Pop',
    'menu.stashBranch': '스태시에서 브랜치 만들기…',
    'menu.stashDrop': '스태시 삭제 (Drop)',
    'menu.copyStashName': '스태시 이름 복사',
    'menu.copyStashHash': '스태시 해시 복사',

    'modal.resetFile.title': '파일 되돌리기',
    'modal.resetFile.body': "'{path}' 파일을 {hash} 시점 내용으로 덮어씁니다. 현재 작업 트리의 변경은 사라집니다.",
    'modal.stashBranch.title': '스태시에서 브랜치 만들기',
    'modal.stashBranch.body': '{selector} 의 변경 사항을 담은 새 브랜치를 만들고 체크아웃합니다.',
    'modal.stashDrop.title': '스태시 삭제',
    'modal.stashDrop.body': '{selector} 를 삭제합니다. 되돌릴 수 없습니다.',
    'modal.resetChanges.title': '변경 사항 리셋',
    'modal.resetChanges.body': 'HEAD로 리셋합니다. Hard는 커밋되지 않은 변경을 모두 잃습니다.',
    'modal.cleanUntracked.title': '추적되지 않은 파일 정리',
    'modal.cleanUntracked.body': '추적되지 않은 파일을 삭제합니다. 되돌릴 수 없습니다.',
    'modal.cleanUntracked.directories': '추적되지 않은 디렉터리도 함께 삭제',
    'modal.merge.title': '브랜치 병합',
    'modal.merge.source': '병합할 소스',
    'modal.merge.noFf': '항상 병합 커밋 생성 (--no-ff)',
    'modal.merge.squash': '스쿼시 병합 (--squash)',
    'modal.merge.target': '병합할 브랜치',
    'modal.rebase.title': '리베이스',
    'modal.rebase.body': "현재 브랜치의 커밋을 '{target}' 위로 재배치합니다. 충돌 시 작업이 중단됩니다.",
    'modal.newBranch.title': '새 브랜치',
    'modal.newBranch.name': '브랜치 이름',
    'modal.newBranch.start': '시작 지점',
    'modal.newBranch.checkout': '생성 후 체크아웃',
    'modal.renameBranch.title': '브랜치 이름 변경',
    'modal.renameBranch.name': '새 이름',
    'modal.deleteBranch.title': '브랜치 삭제',
    'modal.deleteBranch.body': "로컬 브랜치 '{name}'을(를) 삭제합니다.",
    'modal.deleteBranch.force': '병합되지 않은 커밋이 있어도 강제 삭제 (-D)',
    'modal.deleteRemoteBranch.title': '원격 브랜치 삭제',
    'modal.deleteRemoteBranch.body': "원격 브랜치 '{name}'을(를) 삭제합니다. 되돌릴 수 없습니다.",
    'modal.newTag.title': '새 태그',
    'modal.newTag.name': '태그 이름',
    'modal.newTag.hash': '대상 커밋',
    'modal.newTag.message': '메시지 (비우면 lightweight 태그)',
    'modal.deleteTag.title': '태그 삭제',
    'modal.deleteTag.body': "태그 '{name}'을(를) 삭제합니다.",
    'modal.deleteTag.remote': '원격(origin) 태그도 함께 삭제',
    'modal.resetCommit.mode': '모드',
    'modal.resetCommit.soft': 'Soft — 변경 사항 유지(스테이징)',
    'modal.resetCommit.mixed': 'Mixed — 변경 사항 유지(언스테이징)',
    'modal.resetCommit.hard': 'Hard — 모든 변경 사항 폐기',
    'modal.resetCommit.hardWarn': 'Hard reset은 커밋되지 않은 변경 사항을 모두 잃습니다.',
    'modal.discard.title': '변경 사항 취소',
    'modal.discard.titleUntracked': '파일 삭제',
    'modal.discard.bodyUntracked': "추적되지 않은 파일 '{path}'을(를) 삭제합니다.",
    'modal.discard.body': "'{path}'의 커밋되지 않은 변경 사항을 되돌립니다. 되돌릴 수 없습니다.",
    'modal.stashSave.title': '스태시 저장',
    'modal.stashSave.message': '메시지 (선택)',
    'modal.stashSave.untracked': '추적되지 않은 파일 포함 (-u)',
    'modal.abort.title': '작업 중단',
    'modal.abort.body': '{op} 작업을 중단하고 이전 상태로 되돌립니다.',
    'modal.resetMode.mixed': 'Mixed — 작업 트리는 유지, 인덱스만 리셋',
    'modal.resetMode.hard': 'Hard — 모든 변경 사항 폐기',

    'toast.done': '완료했습니다.',
    'toast.failed': '작업을 완료하지 못했습니다.',
    'toast.alreadyOnBranch': "이미 '{name}' 브랜치에 있습니다.",
    'toast.needBranchName': '브랜치 이름을 입력하세요.',
    'toast.needNewName': '새 이름을 입력하세요.',
    'toast.needTagName': '태그 이름을 입력하세요.',
    'toast.needMessage': '커밋 메시지를 입력하세요.',
    'toast.nothingStaged': '스테이징된 파일이 없습니다. 먼저 변경 사항을 스테이징하세요.',
    'toast.alreadyAtHead': '이미 HEAD가 이 커밋을 가리킵니다.',
    'toast.noBranchToMerge': '병합할 다른 브랜치가 없습니다.',
  };

  const TABLES = { en: EN, ko: KO };
  const PREF_KEY = 'openidea.git-graph.prefs.v1';

  function storedLocale() {
    try {
      const raw = window.localStorage.getItem(PREF_KEY);
      const value = raw ? JSON.parse(raw).locale : null;
      return value && TABLES[value] ? value : null;
    } catch (_) {
      return null;
    }
  }

  function detect() {
    try {
      const query = new URLSearchParams(window.location.search).get('lang');
      if (query && TABLES[query]) return query;
    } catch (_) {
      /* no location */
    }
    const saved = storedLocale();
    if (saved) return saved;
    const nav = (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en').toLowerCase();
    return nav.startsWith('ko') ? 'ko' : 'en';
  }

  let locale = detect();

  function t(key, vars) {
    const table = TABLES[locale] || EN;
    let text = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : EN[key];
    if (text === undefined) return key;
    if (vars) {
      for (const name of Object.keys(vars)) text = text.split('{' + name + '}').join(String(vars[name]));
    }
    return text;
  }

  function apply(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((node) => {
      node.setAttribute('title', t(node.dataset.i18nTitle));
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
      node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
    });
    scope.querySelectorAll('[data-i18n-aria]').forEach((node) => {
      node.setAttribute('aria-label', t(node.dataset.i18nAria));
    });
  }

  function setLocale(next) {
    if (!TABLES[next] || next === locale) return;
    locale = next;
    apply();
    document.dispatchEvent(new CustomEvent('git-graph-locale', { detail: { locale } }));
  }

  window.GitGraphI18n = Object.freeze({
    t,
    apply,
    setLocale,
    locales: Object.keys(TABLES),
    get locale() {
      return locale;
    },
  });
})();
