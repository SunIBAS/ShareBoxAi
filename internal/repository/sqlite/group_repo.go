package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/google/uuid"
)

// GroupRepo implements repository.GroupRepository with SQLite.
type GroupRepo struct {
	writer *sql.DB
	reader *sql.DB
}

// NewGroupRepo creates a new user group repository.
func NewGroupRepo(db *DB) *GroupRepo {
	return &GroupRepo{writer: db.Writer, reader: db.Reader}
}

const groupColumns = `g.id, g.name, g.description, g.permissions, g.created_at, g.updated_at,
	(SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS user_count`

func scanGroup(row interface {
	Scan(dest ...interface{}) error
}) (*domain.UserGroup, error) {
	g := &domain.UserGroup{}
	var rawPermissions string
	if err := row.Scan(&g.ID, &g.Name, &g.Description, &rawPermissions, &g.CreatedAt, &g.UpdatedAt, &g.UserCount); err != nil {
		return nil, err
	}
	g.Permissions = decodePermissions(rawPermissions)
	return g, nil
}

func encodeGroupPermissions(list []string) string {
	normalized := domain.NormalizeCapabilities(list)
	if normalized == nil {
		return "[]"
	}
	raw, err := json.Marshal(normalized)
	if err != nil {
		return "[]"
	}
	return string(raw)
}

func (r *GroupRepo) Create(ctx context.Context, group *domain.UserGroup) error {
	if strings.TrimSpace(group.Name) == "" {
		return fmt.Errorf("group name is required")
	}
	if group.ID == "" {
		group.ID = uuid.New().String()
	}
	now := time.Now()
	group.CreatedAt = now
	group.UpdatedAt = now
	group.Permissions = domain.NormalizeCapabilities(group.Permissions)

	_, err := r.writer.ExecContext(ctx,
		`INSERT INTO user_groups (id, name, description, permissions, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		group.ID, group.Name, group.Description, encodeGroupPermissions(group.Permissions),
		group.CreatedAt, group.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("create group: %w", err)
	}
	return nil
}

func (r *GroupRepo) GetByID(ctx context.Context, id string) (*domain.UserGroup, error) {
	row := r.reader.QueryRowContext(ctx, `SELECT `+groupColumns+` FROM user_groups g WHERE g.id = ?`, id)
	group, err := scanGroup(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get group: %w", err)
	}
	return group, nil
}

func (r *GroupRepo) GetByName(ctx context.Context, name string) (*domain.UserGroup, error) {
	row := r.reader.QueryRowContext(ctx,
		`SELECT `+groupColumns+` FROM user_groups g WHERE g.name = ? COLLATE NOCASE`, strings.TrimSpace(name))
	group, err := scanGroup(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get group by name: %w", err)
	}
	return group, nil
}

func (r *GroupRepo) List(ctx context.Context) ([]domain.UserGroup, error) {
	rows, err := r.reader.QueryContext(ctx,
		`SELECT `+groupColumns+` FROM user_groups g ORDER BY g.name COLLATE NOCASE`)
	if err != nil {
		return nil, fmt.Errorf("list groups: %w", err)
	}
	defer rows.Close()

	groups := []domain.UserGroup{}
	for rows.Next() {
		g, err := scanGroup(rows)
		if err != nil {
			return nil, fmt.Errorf("scan group: %w", err)
		}
		groups = append(groups, *g)
	}
	return groups, rows.Err()
}

func (r *GroupRepo) Update(ctx context.Context, group *domain.UserGroup) error {
	group.Permissions = domain.NormalizeCapabilities(group.Permissions)
	group.UpdatedAt = time.Now()
	res, err := r.writer.ExecContext(ctx,
		`UPDATE user_groups SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?`,
		group.Name, group.Description, encodeGroupPermissions(group.Permissions), group.UpdatedAt, group.ID,
	)
	if err != nil {
		return fmt.Errorf("update group: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("group not found")
	}
	return nil
}

// Delete removes a group and moves its members to the default group. Linked
// accounts always keep a group, so no user silently loses their permissions.
func (r *GroupRepo) Delete(ctx context.Context, id string) error {
	if id == domain.DefaultGroupID {
		return fmt.Errorf("the default group cannot be deleted")
	}
	tx, err := r.writer.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin delete group tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx,
		`UPDATE users SET group_id = ? WHERE group_id = ?`, domain.DefaultGroupID, id); err != nil {
		return fmt.Errorf("reassign group members: %w", err)
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM user_groups WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete group: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("group not found")
	}
	return tx.Commit()
}

func (r *GroupRepo) CountUsers(ctx context.Context, groupID string) (int, error) {
	var count int
	err := r.reader.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE group_id = ?`, groupID).Scan(&count)
	return count, err
}
