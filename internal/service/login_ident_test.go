package service_test

import (
	"context"
	"testing"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/repository/sqlite"
	"github.com/abdullaabdullazade/freedrive/internal/service"
)

// newGroupTestAuth gives a fresh auth service together with the group repository
// so a test can create user groups and assign accounts to them.
func newGroupTestAuth(t *testing.T) (*service.AuthService, *sqlite.UserRepo, *sqlite.GroupRepo, *sqlite.DB) {
	t.Helper()
	db, err := sqlite.New(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.Migrate(); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	userRepo := sqlite.NewUserRepo(db)
	groupRepo := sqlite.NewGroupRepo(db)
	auth := service.NewAuthService(userRepo, sqlite.NewEmail2FARepo(db), sqlite.NewTotpBackupRepo(db), sqlite.NewSessionRepo(db), "test-secret-key-at-least-32-bytes!!")
	return auth, userRepo, groupRepo, db
}

func TestGetByUsernameFindsTheAccountCaseInsensitively(t *testing.T) {
	_, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()
	user := createTestUser(t, userRepo, "Dana Scully", "dana@test.local")

	found, err := userRepo.GetByUsername(ctx, "Dana Scully")
	if err != nil {
		t.Fatalf("get by username: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatal("expected the account by its exact username")
	}

	found, err = userRepo.GetByUsername(ctx, "dana scully")
	if err != nil {
		t.Fatalf("get by username lowercased: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatal("expected the username lookups to be case-insensitive, so bob and BOB find the same account")
	}

	missing, err := userRepo.GetByUsername(ctx, "nobody")
	if err != nil {
		t.Fatalf("get missing username: %v", err)
	}
	if missing != nil {
		t.Fatal("expected no account for an unknown username")
	}
}

func TestFindUserByLoginIdentAcceptsEmailAndUsername(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()
	user := createTestUser(t, userRepo, "clerk", "clerk@test.local")

	for _, ident := range []string{"clerk@test.local", "CLERK@TEST.LOCAL", "clerk", "CLERK", "  clerk  "} {
		found, err := auth.FindUserByLoginIdent(ctx, ident)
		if err != nil {
			t.Fatalf("find %q: %v", ident, err)
		}
		if found == nil || found.ID != user.ID {
			t.Fatalf("expected %q to resolve to the account", ident)
		}
	}

	found, err := auth.FindUserByLoginIdent(ctx, "")
	if err != nil {
		t.Fatalf("find empty: %v", err)
	}
	if found != nil {
		t.Fatal("expected no account for an empty identifier")
	}

	found, err = auth.FindUserByLoginIdent(ctx, "nobody")
	if err != nil {
		t.Fatalf("find unknown: %v", err)
	}
	if found != nil {
		t.Fatal("expected no account for an unknown identifier")
	}
}

func TestVerifyCredentialsAcceptsTheUsername(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()
	user := createTestUser(t, userRepo, "paul", "paul@test.local")

	found, err := auth.VerifyCredentials(ctx, "paul", "password1")
	if err != nil {
		t.Fatalf("verify by username: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatal("expected the username sign-in to return the account")
	}

	if _, err := auth.VerifyCredentials(ctx, "paul", "wrong-password"); err != service.ErrInvalidCredentials {
		t.Fatalf("expected invalid credentials for a wrong password, got %v", err)
	}
	if _, err := auth.VerifyCredentials(ctx, "nobody", "password1"); err != service.ErrInvalidCredentials {
		t.Fatalf("expected invalid credentials for an unknown username, got %v", err)
	}

	user.Suspended = true
	if err := userRepo.Update(ctx, user); err != nil {
		t.Fatalf("supend user: %v", err)
	}
	if _, err := auth.VerifyCredentials(ctx, "paul", "password1"); err != service.ErrAccountSuspended {
		t.Fatalf("expected the suspended account to be rejcted, got %v", err)
	}
}

func TestRegisterCarriesTheInviteGroup(t *testing.T) {
	auth, userRepo, groupRepo, db := newGroupTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	// The first account becomes the administrator; the second one is invited.
	createTestUser(t, userRepo, "owner", "owner@test.local")

	group := &domain.UserGroup{
		Name:        "财务组",
		Description: "财务人员",
		Permissions: []string{string(domain.CapFileUpload), string(domain.CapFolderCreate)},
	}
	if err := groupRepo.Create(ctx, group); err != nil {
		t.Fatalf("create group: %v", err)
	}

	invite := &domain.InviteLink{
		Code:       "INVITE-GROUP-1",
		CreatedBy:  "owner",
		Email:      "clerk@test.local",
		Role:       domain.RoleUser,
		GroupID:    group.ID,
		QuotaBytes: 1 << 30,
		MaxUses:    1,
	}
	if err := userRepo.CreateInvite(ctx, invite); err != nil {
		t.Fatalf("create invite: %v", err)
	}

	stored, err := userRepo.GetInviteByCode(ctx, "INVITE-GROUP-1")
	if err != nil {
		t.Fatalf("get invite: %v", err)
	}
	if stored == nil {
		t.Fatal("expected the invite to be stored")
	}
	if stored.GroupID != group.ID {
		t.Fatalf("expected the invite to carry the group %q, got %q", group.ID, stored.GroupID)
	}

	user, err := auth.Register(ctx, "clerk@test.local", "clerk", "clerkpass1", "INVITE-GROUP-1")
	if err != nil {
		t.Fatalf("register with invite: %v", err)
	}
	if user.GroupID != group.ID {
		t.Fatalf("expected the invited account to join %q, got %q", group.ID, user.GroupID)
	}

	// The stored row must carry the group too, otherwise the next sign-in loses it.
	reloaded, err := userRepo.GetByUsername(ctx, "clerk")
	if err != nil {
		t.Fatalf("reload user: %v", err)
	}
	if reloaded == nil || reloaded.GroupID != group.ID {
		t.Fatalf("expected the stored account to keep the group %q", group.ID)
	}
}

func TestRegisterByAdminIsIndependentOfRegistrationMode(t *testing.T) {
	auth, _, groupRepo, db := newGroupTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	group := &domain.UserGroup{Name: "Read Only", Permissions: []string{string(domain.CapShareLink)}}
	if err := groupRepo.Create(ctx, group); err != nil {
		t.Fatalf("create group: %v", err)
	}

	// No invite code and no user count fiddle: the administrator creates the
	// account, so the public registration mode must not matter here.
	user, err := auth.RegisterByAdmin(ctx, "auditor@test.local", "auditor", "auditpass1", group.ID, []string{string(domain.CapFileUpload)})
	if err != nil {
		t.Fatalf("register by admin: %v", err)
	}
	if user.Role != domain.RoleUser {
		t.Fatalf("expected a regular user, got %q", user.Role)
	}
	if user.GroupID != group.ID {
		t.Fatalf("expected the group %q, got %q", group.ID, user.GroupID)
	}
	if len(user.ExtraPermissions) != 1 || user.ExtraPermissions[0] != string(domain.CapFileUpload) {
		t.Fatalf("expected the extra permission to be stored, got %v", user.ExtraPermissions)
	}

	if _, err := auth.RegisterByAdmin(ctx, "auditor@test.local", "other", "pass1234", "", nil); err != service.ErrUserExists {
		t.Fatalf("expected the duplucate email to be rejcted, got %v", err)
	}
	if _, err := auth.RegisterByAdmin(ctx, "other@test.local", "AUDITOR", "pass1234", "", nil); err != service.ErrUsernameTaken {
		t.Fatalf("expected the duplucate username to be rejcted, got %v", err)
	}
	if _, err := auth.RegisterByAdmin(ctx, "not-an-email", "someone", "pass1234", "", nil); err != service.ErrInvalidEmail {
		t.Fatalf("expected an invalid email to be rejcted, got %v", err)
	}
}
