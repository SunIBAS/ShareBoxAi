package service_test

import (
	"context"
	"testing"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/repository/sqlite"
	"github.com/abdullaabdullazade/freedrive/internal/service"
	"golang.org/x/crypto/bcrypt"
)

// createTestGroup makes a user group the invite tests can point at.
func createTestGroup(t *testing.T, db *sqlite.DB, name string) *domain.UserGroup {
	t.Helper()
	groupRepo := sqlite.NewGroupRepo(db)
	group := &domain.UserGroup{
		Name:        name,
		Description: "test group",
		Permissions: []string{string(domain.CapFileUpload), string(domain.CapShareLink)},
	}
	if err := groupRepo.Create(context.Background(), group); err != nil {
		t.Fatalf("create group: %v", err)
	}
	return group
}

func newTestInvite(t *testing.T, userRepo *sqlite.UserRepo, ownerID, code, email, groupID string, maxUses int) *domain.InviteLink {
	t.Helper()
	invite := &domain.InviteLink{
		Code:       code,
		CreatedBy:  ownerID,
		Email:      email,
		Role:       domain.RoleUser,
		GroupID:    groupID,
		QuotaBytes: 1 << 30,
		MaxUses:    maxUses,
	}
	if err := userRepo.CreateInvite(context.Background(), invite); err != nil {
		t.Fatalf("create invite: %v", err)
	}
	return invite
}

// newTestInviteOwner makes the account that owns invites (invite_links
// references users(id), so invites need a real creator).
func newTestInviteOwner(t *testing.T, userRepo *sqlite.UserRepo) *domain.User {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte("password1"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	owner := &domain.User{
		ID:           "owner-user",
		Email:        "owner@test.local",
		Username:     "owner",
		PasswordHash: string(hash),
		Role:         domain.RoleAdmin,
		QuotaBytes:   1 << 30,
	}
	if err := userRepo.Create(context.Background(), owner); err != nil {
		t.Fatalf("create owner: %v", err)
	}
	return owner
}

// TestSignInWithEmailAddress checks the classic path still works: the sign-in
// box is filled with the email address of the account.
func TestSignInWithEmailAddress(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()
	user := createTestUser(t, userRepo, "user-email", "Email.User@test.local")

	found, err := auth.VerifyCredentials(ctx, "Email.User@test.local", "password1")
	if err != nil {
		t.Fatalf("verify by email: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatalf("verify by email returned the wrong account: %v", found)
	}

	// Email addresses stay case-insensitive.
	found, err = auth.VerifyCredentials(ctx, "  EMAIL.user@TEST.local  ", "password1")
	if err != nil {
		t.Fatalf("verify by upper-case email: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatalf("upper-case email did not find the account: %v", found)
	}
}

// TestSignInWithUsername is the feature the fork asked for: the same sign-in
// box takes the username, no email address required.
func TestSignInWithUsername(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	hash, err := bcrypt.GenerateFromPassword([]byte("password1"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	user := &domain.User{
		ID:           "user-name",
		Email:        "named@test.local",
		Username:     "alice",
		PasswordHash: string(hash),
		Role:         domain.RoleUser,
		QuotaBytes:   1 << 30,
	}
	if err := userRepo.Create(ctx, user); err != nil {
		t.Fatalf("create user: %v", err)
	}

	found, err := auth.VerifyCredentials(ctx, "alice", "password1")
	if err != nil {
		t.Fatalf("verify by username: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatalf("verify by username returned the wrong account: %v", found)
	}

	// Usernames are case-insensitive on sign-in too.
	found, err = auth.VerifyCredentials(ctx, " ALICE ", "password1")
	if err != nil {
		t.Fatalf("verify by upper-case username: %v", err)
	}
	if found == nil || found.ID != user.ID {
		t.Fatalf("upper-case username did not find the account: %v", found)
	}

	// A wrong password must still be rejcted on the username path.
	if _, err := auth.VerifyCredentials(ctx, "alice", "wrong-password"); err != service.ErrInvalidCredentials {
		t.Fatalf("wrong password must be ErrInvalidCredentials, got %v", err)
	}

	// Unknown identifiers must be rejcted, not crash.
	if _, err := auth.VerifyCredentials(ctx, "nobody", "password1"); err != service.ErrInvalidCredentials {
		t.Fatalf("unknown username must be ErrInvalidCredentials, got %v", err)
	}
	if _, err := auth.VerifyCredentials(ctx, "nobody@test.local", "password1"); err != service.ErrInvalidCredentials {
		t.Fatalf("unknown email must be ErrInvalidCredentials, got %v", err)
	}
	if _, err := auth.VerifyCredentials(ctx, "   ", "password1"); err != service.ErrInvalidCredentials {
		t.Fatalf("empty identifier must be ErrInvalidCredentials, got %v", err)
	}
}

// TestFindUserByLoginIdentPrefersEmailForm documents the resolution order: an
// identifier containing "@" is always treated as an email address, and a
// username never falls back into another account.
func TestFindUserByLoginIdentPrefersEmailForm(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()
	createTestUser(t, userRepo, "user-pref", "pref@test.local")

	byUsernam, err := auth.FindUserByLoginIdent(ctx, "user-pref")
	if err != nil {
		t.Fatalf("find by username: %v", err)
	}
	if byUsernam == nil || byUsernam.Email != "pref@test.local" {
		t.Fatalf("find by username returned %v", byUsernam)
	}

	byEmail, err := auth.FindUserByLoginIdent(ctx, "pref@test.local")
	if err != nil {
		t.Fatalf("find by email: %v", err)
	}
	if byEmail == nil || byEmail.ID != byUsernam.ID {
		t.Fatalf("find by email returned %v", byEmail)
	}

	if missing, err := auth.FindUserByLoginIdent(ctx, ""); err != nil || missing != nil {
		t.Fatalf("empty identifier must resolve to nil,nil; got %v,%v", missing, err)
	}
}

// TestRegisterJoinsInvitedUserGroup is the group half of the feature: the
// group chosen while creating the invite travels with the invite link and
// becomes the new account's group, so permissions come from the group.
func TestRegisterJoinsInvitedUserGroup(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	group := createTestGroup(t, db, "会计组")
	owner := newTestInviteOwner(t, userRepo)
	newTestInvite(t, userRepo, owner.ID, "INVITE-GROUP-1", "invitee@test.local", group.ID, 1)

	// The group must round-trip through the repository first.
	stored, err := userRepo.GetInviteByCode(ctx, "INVITE-GROUP-1")
	if err != nil {
		t.Fatalf("get invite: %v", err)
	}
	if stored == nil || stored.GroupID != group.ID {
		t.Fatalf("invite group did not round-trip through the repository: %v", stored)
	}

	user, err := auth.Register(ctx, "invitee@test.local", "invitee", "password1", "INVITE-GROUP-1")
	if err != nil {
		t.Fatalf("register with invite: %v", err)
	}
	if user.GroupID != group.ID {
		t.Fatalf("registered user must join the invited group %q, got %q", group.ID, user.GroupID)
	}

	// And the account is usable by username right after registration.
	found, err := auth.VerifyCredentials(ctx, "invitee", "password1")
	if err != nil {
		t.Fatalf("verify freshly registered username: %v", err)
	}
	if found == nil || found.GroupID != group.ID {
		t.Fatalf("new account did not keep its group on sign-in: %v", found)
	}

	// Signing in with the email address must find the same account.
	byEmail, err := auth.VerifyCredentials(ctx, "invitee@test.local", "password1")
	if err != nil {
		t.Fatalf("verify freshly registered email: %v", err)
	}
	if byEmail == nil || byEmail.ID != found.ID {
		t.Fatalf("email sign-in found a different account: %v", byEmail)
	}
}

// TestRegisterWithInviteWithoutGroupFallsBackToDefault keeps invites created
// before the group feature working: no group on the invite means the default
// group, never an empty group id.
func TestRegisterWithInviteWithoutGroupFallsBackToDefault(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	newTestInviteOwner(t, userRepo)
	newTestInvite(t, userRepo, "owner-user", "INVITE-NOGROUP-1", "plain@test.local", "", 1)

	user, err := auth.Register(ctx, "plain@test.local", "plainuser", "password1", "INVITE-NOGROUP-1")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if user.GroupID != domain.DefaultGroupID {
		t.Fatalf("user without invited group must join %q, got %q", domain.DefaultGroupID, user.GroupID)
	}
}

// TestRegisterRejectsTakenUsernam covers the new uniques check: two accounts
// cannot share a username, otherwise username sign-in would be ambiguous.
func TestRegisterRejectsTakenUsernam(t *testing.T) {
	auth, userRepo, db := newTestAuth(t)
	defer db.Close()
	ctx := context.Background()

	hash, err := bcrypt.GenerateFromPassword([]byte("password1"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	first := &domain.User{
		ID:           "user-first",
		Email:        "first@test.local",
		Username:     "shared-name",
		PasswordHash: string(hash),
		Role:         domain.RoleUser,
		QuotaBytes:   1 << 30,
	}
	if err := userRepo.Create(ctx, first); err != nil {
		t.Fatalf("create first user: %v", err)
	}

	// Case-only differences are duplicates as well, because sign-in resolves
	// usernames case-insensitively.
	newTestInviteOwner(t, userRepo)
	newTestInvite(t, userRepo, "owner-user", "INVITE-DUP-1", "second@test.local", "", 1)
	if _, err := auth.Register(ctx, "second@test.local", "Shared-Name", "password1", "INVITE-DUP-1"); err != service.ErrUsernameTaken {
		t.Fatalf("duplicate username must be ErrUsernameTaken, got %v", err)
	}

	// A fresh username on the same shape of invite must still work.
	newTestInvite(t, userRepo, "owner-user", "INVITE-DUP-2", "third@test.local", "", 1)
	if _, err := auth.Register(ctx, "third@test.local", "Fresh-Name", "password1", "INVITE-DUP-2"); err != nil {
		t.Fatalf("fresh username must register, got %v", err)
	}
}
