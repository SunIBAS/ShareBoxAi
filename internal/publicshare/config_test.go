package publicshare

import "testing"

func TestMountCanWriteWithWriteUsers(t *testing.T) {
	m := Mount{Mode: ModeReadWrite, WriteUsers: []string{"u1", "u2"}}

	if !m.CanWrite(false, false, "u1", "g1") {
		t.Fatal("a listed user should be able to write")
	}
	if m.CanWrite(false, false, "u3", "g1") {
		t.Fatal("an unlisted user should not be able to write")
	}
	if !m.CanWrite(true, false, "nobody", "") {
		t.Fatal("administrators should always be able to write")
	}
	if m.CanWrite(false, true, "", "") {
		t.Fatal("anonymous visitors should never write when an allowlist exists")
	}
	if !m.WriteRestricted() {
		t.Fatal("a mount with write users should report restricted writes")
	}
}

func TestMountCanWriteWithWriteGroups(t *testing.T) {
	m := Mount{Mode: ModeReadWrite, WriteGroups: []string{"editors"}}

	if !m.CanWrite(false, false, "u1", "editors") {
		t.Fatal("a member of a write group should be able to write")
	}
	if m.CanWrite(false, false, "u1", "viewers") {
		t.Fatal("a member of another group should not be able to write")
	}
	if m.CanWrite(false, false, "u1", "") {
		t.Fatal("a user without a group should not be able to write")
	}
}

func TestMountCanWriteWithoutAllowlist(t *testing.T) {
	m := Mount{Mode: ModeReadWrite}
	if !m.CanWrite(false, true, "", "") {
		t.Fatal("an rw mount without an allowlist keeps the historical open behaviour")
	}
	if m.WriteRestricted() {
		t.Fatal("a mount without an allowlist is not write restricted")
	}
}

func TestMountReadOnlyNeverWrites(t *testing.T) {
	m := Mount{Mode: ModeReadOnly, WriteUsers: []string{"u1"}}
	if m.CanWrite(false, false, "u1", "") {
		t.Fatal("a read-only mount must not allow writes")
	}
	if m.GrantsWrite("u1", "") {
		t.Fatal("a read-only mount must not grant writes")
	}
}

func TestNormalizeMountsWriteAllowlists(t *testing.T) {
	in := []Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadWrite,
		WriteGroups: []string{" editors ", "editors", ""},
		WriteUsers:  []string{" u1 ", "u1", ""},
	}}
	out, err := normalizeMounts(in, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	if got := out[0].WriteGroups; len(got) != 1 || got[0] != "editors" {
		t.Fatalf("write groups not normalized: %#v", got)
	}
	if got := out[0].WriteUsers; len(got) != 1 || got[0] != "u1" {
		t.Fatalf("write users not normalized: %#v", got)
	}
}

func TestNormalizeMountsDropsAllowlistsWhenReadOnly(t *testing.T) {
	in := []Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadOnly,
		WriteGroups: []string{"editors"},
		WriteUsers:  []string{"u1"},
	}}
	out, err := normalizeMounts(in, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	if len(out[0].WriteGroups) != 0 || len(out[0].WriteUsers) != 0 {
		t.Fatalf("read-only mount kept write allowlists: %#v", out[0])
	}
}

func TestRestrictedMountKeepsWriteUsersVisible(t *testing.T) {
	in := []Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadWrite,
		Visibility:  VisibilityRestricted,
		UserIDs:     []string{"viewer"},
		WriteUsers:  []string{"editor"},
		WriteGroups: nil,
	}}
	out, err := normalizeMounts(in, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	visible := map[string]bool{}
	for _, id := range out[0].UserIDs {
		visible[id] = true
	}
	if !visible["viewer"] || !visible["editor"] {
		t.Fatalf("write users should be visible on a restricted mount: %#v", out[0].UserIDs)
	}
	if !out[0].VisibleTo("editor") || !out[0].VisibleTo("viewer") {
		t.Fatal("both the viewer and the write user should see the mount")
	}
}

func TestRestrictedMountWithoutAnyUserIsRejected(t *testing.T) {
	in := []Mount{{
		Name:       "资料",
		Path:       ".",
		Mode:       ModeReadWrite,
		Visibility: VisibilityRestricted,
	}}
	if _, err := normalizeMounts(in, false); err == nil {
		t.Fatal("a restricted mount with no accounts must be rejected")
	}
}

func TestMountCanCreateAllowsUploadOnly(t *testing.T) {
	m := Mount{
		Mode:         ModeReadWrite,
		WriteUsers:   []string{"editor"},
		CreateGroups: []string{"uploaders"},
	}

	if !m.CanCreate(false, false, "u2", "uploaders") {
		t.Fatal("a member of a create group should be able to upload")
	}
	if m.CanWrite(false, false, "u2", "uploaders") {
		t.Fatal("a member of a create group must not be able to delete")
	}
	if !m.GrantsCreate("u2", "uploaders") {
		t.Fatal("GrantsCreate should accept a create group member")
	}

	if !m.CanCreate(false, false, "editor", "") {
		t.Fatal("a write user should also be able to upload")
	}
	if !m.CanWrite(false, false, "editor", "") {
		t.Fatal("a write user should be able to delete")
	}

	if m.CanCreate(false, false, "u3", "") {
		t.Fatal("an unlisted user must not be able to upload")
	}
	if m.CanCreate(false, true, "", "") {
		t.Fatal("anonymous visitors must not upload when an allowlist exists")
	}
	if !m.CanCreate(true, false, "nobody", "") {
		t.Fatal("administrators should always be able to upload")
	}
}

func TestMountCanCreateReadOnly(t *testing.T) {
	m := Mount{Mode: ModeReadOnly, CreateGroups: []string{"uploaders"}}
	if m.CanCreate(false, false, "u1", "uploaders") {
		t.Fatal("a read-only mount must not allow uploads")
	}
	if m.GrantsCreate("u1", "uploaders") {
		t.Fatal("a read-only mount must not grant creates")
	}
}

func TestMountCanCreateWithoutAllowlist(t *testing.T) {
	m := Mount{Mode: ModeReadWrite}
	if !m.CanCreate(false, true, "", "") {
		t.Fatal("an rw mount without any allowlist keeps the open behaviour")
	}
}// 目标场景：访客可看、登录用户可上传、只有指名组能删除。
func TestMountLevelsSplitUploadFromDelete(t *testing.T) {
	m := Mount{
		Mode:        ModeReadWrite,
		Visibility:  VisibilityPublic,
		CreateLevel: LevelUsers,
		WriteLevel:  LevelGranted,
		WriteGroups: []string{"managers"},
	}

	if !m.CanCreate(false, false, "u1", "viewers") {
		t.Fatal("a signed-in viewer should be able to upload")
	}
	if m.CanCreate(false, true, "", "") {
		t.Fatal("anonymous visitors should not upload at the users level")
	}
	if m.CanWrite(false, false, "u1", "viewers") {
		t.Fatal("a plain viewer must not be able to delete")
	}
	if !m.CanWrite(false, false, "u2", "managers") {
		t.Fatal("a named group should be able to delete")
	}
	if m.CanWrite(false, true, "", "") {
		t.Fatal("anonymous visitors must not delete at the granted level")
	}
	if !m.CanCreate(true, true, "", "") || !m.CanWrite(true, false, "anyone", "") {
		t.Fatal("administrators always pass both gates")
	}
}

// 旧配置（只有名单、没有 level 字段）要推导成 granted，行为不变。
func TestMountLevelsDerivedFromOldAllowlists(t *testing.T) {
	m := Mount{Mode: ModeReadWrite, WriteUsers: []string{"editor"}}
	if m.WriteAccessLevel() != LevelGranted || m.CreateAccessLevel() != LevelGranted {
		t.Fatal("allowlists without a level should mean granted")
	}
	if m.CanCreate(false, false, "someone", "") {
		t.Fatal("an unlisted account must not upload")
	}
	open := Mount{Mode: ModeReadWrite}
	if open.WriteAccessLevel() != LevelVisible || open.CreateAccessLevel() != LevelVisible {
		t.Fatal("an empty rw mount should stay open to every viewer")
	}
	if open.CanWrite(false, true, "", "") == false {
		t.Fatal("visible means the public visitor may write an open rw mount")
	}
}

// 「可见是基础」：看不到目录的账号，即使名字在名单里也不能上传或删除。
func TestRightsRootedInVisibility(t *testing.T) {
	restricted := Mount{
		Mode:        ModeReadWrite,
		Visibility:  VisibilityRestricted,
		UserIDs:     []string{"viewer"},
		CreateLevel: LevelUsers,
		WriteLevel:  LevelUsers,
	}
	if restricted.CanWrite(false, false, "stranger", "") {
		t.Fatal("an account outside the audience must not delete, even at the users level")
	}
	if restricted.CanCreate(false, false, "stranger", "") {
		t.Fatal("an account outside the audience must not upload")
	}
	if !restricted.CanWrite(false, false, "viewer", "") {
		t.Fatal("a listed viewer should delete at the users level")
	}

	normalized, err := normalizeMounts([]Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadWrite,
		Visibility:  VisibilityRestricted,
		UserIDs:     []string{"viewer"},
		WriteUsers:  []string{"editor"},
		CreateLevel: LevelUsers,
	}}, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	got := normalized[0]
	if !got.VisibleTo("editor") {
		t.Fatal("a write grantee must become visible on a restricted mount")
	}
	if !got.CanWrite(false, false, "editor", "") {
		t.Fatal("the editor should delete after being made visible")
	}
	if got.CanWrite(false, false, "nobody", "") {
		t.Fatal("an account outside the audience must never write")
	}

	usersOnly := Mount{Mode: ModeReadWrite, Visibility: VisibilityUsers, WriteLevel: LevelVisible}
	if usersOnly.CanWrite(false, true, "", "") {
		t.Fatal("a visitor who cannot see a users mount cannot write it")
	}
	if !usersOnly.CanWrite(false, false, "u1", "") {
		t.Fatal("a signed-in viewer may write a users mount at the visible level")
	}

	closed := Mount{Mode: ModeReadWrite, WriteLevel: LevelNone, CreateLevel: LevelNone}
	if closed.CanWrite(false, false, "u1", "") || closed.CanCreate(false, false, "u1", "") {
		t.Fatal("the none level closes both uploads and deletes for accounts")
	}
	if !closed.CanWrite(true, false, "admin", "") || !closed.CanCreate(true, false, "admin", "") {
		t.Fatal("administrators pass the none level")
	}
}

// 「可删即可传」：删除权限永远附带上传权限，两级权限不能自相矛盾。
func TestDeleteImpliesUpload(t *testing.T) {
	m := Mount{
		Mode:        ModeReadWrite,
		Visibility:  VisibilityPublic,
		CreateLevel: LevelGranted,
		WriteLevel:  LevelUsers,
	}
	if !m.CanCreate(false, false, "u1", "anyone") {
		t.Fatal("an account that may delete must be able to upload")
	}
	if m.CanCreate(false, true, "", "") {
		t.Fatal("a visitor may neither delete nor upload at the users level")
	}
}

// 保存时上传档位不得窄于删除档位，否则文件里会写出自相矛盾的组合。
func TestNormalizeMountsKeepsUploadAsWideAsDelete(t *testing.T) {
	in := []Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadWrite,
		CreateLevel: LevelGranted,
		WriteLevel:  LevelUsers,
	}}
	out, err := normalizeMounts(in, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	if out[0].CreateLevel != LevelUsers {
		t.Fatalf("the upload level should be widened to the delete level, got %q", out[0].CreateLevel)
	}
	if out[0].WriteLevel != LevelUsers {
		t.Fatalf("the delete level should be kept, got %q", out[0].WriteLevel)
	}
}

// 只读挂载文件里不应留下任何档位噪音。
func TestNormalizeMountsClearsLevelsWhenReadOnly(t *testing.T) {
	in := []Mount{{
		Name:        "资料",
		Path:        ".",
		Mode:        ModeReadOnly,
		CreateLevel: LevelAnyone,
		WriteLevel:  LevelAnyone,
	}}
	out, err := normalizeMounts(in, false)
	if err != nil {
		t.Fatalf("normalizeMounts: %v", err)
	}
	if out[0].CreateLevel != "" || out[0].WriteLevel != "" {
		t.Fatalf("a read-only mount should carry no levels: %#v", out[0])
	}
}
