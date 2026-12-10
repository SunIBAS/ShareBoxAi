package main

import (
	"context"
	"embed"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"

	"github.com/abdullaabdullazade/freedrive/internal/adminsettings"
	"github.com/abdullaabdullazade/freedrive/internal/api"
	"github.com/abdullaabdullazade/freedrive/internal/appctl"
	"github.com/abdullaabdullazade/freedrive/internal/config"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
	"github.com/abdullaabdullazade/freedrive/internal/repository/sqlite"
	"github.com/abdullaabdullazade/freedrive/internal/service"
	"github.com/abdullaabdullazade/freedrive/internal/storage"
)

//go:embed all:web
var webFS embed.FS

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Failed to load config: %v", err)
	}

	// The JSON config file (freedrive.json) is the runtime configuration and
	// overrides environment values, so the port can be changed from the UI.
	if err := publicshare.Init(cfg.Port, cfg.Language); err != nil {
		log.Printf("Warning: runtime config could not be loaded: %v", err)
	}
	runtimeCfg := publicshare.Get()
	cfg.Port = runtimeCfg.Port

	db, err := sqlite.New(cfg.DataDir)
	if err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}
	defer db.Close()

	if err := db.Migrate(); err != nil {
		log.Fatalf("Failed to run migrations: %v", err)
	}
	log.Println("✓ Database migrations applied")

	adminsettings.SetDataDir(cfg.DataDir)

	diskStorage, err := storage.NewDiskStorage(cfg.DataDir)
	if err != nil {
		log.Fatalf("Failed to initialize storage: %v", err)
	}

	userRepo := sqlite.NewUserRepo(db)
	groupRepo := sqlite.NewGroupRepo(db)
	fileRepo := sqlite.NewFileRepo(db)
	folderRepo := sqlite.NewFolderRepo(db)
	computerRepo := sqlite.NewComputerRepo(db)
	activityRepo := sqlite.NewActivityRepo(db)
	searchRepo := sqlite.NewSearchRepo(db)
	approvalRepo := sqlite.NewApprovalRepo(db)
	emailChangeRepo := sqlite.NewEmailChangeRepo(db)
	email2faRepo := sqlite.NewEmail2FARepo(db)
	totpBackupRepo := sqlite.NewTotpBackupRepo(db)
	shareRepo := sqlite.NewShareRepo(db)
	commentRepo := sqlite.NewCommentRepo(db)
	passwordResetRepo := sqlite.NewPasswordResetRepo(db)
	cryptoRepo := sqlite.NewCryptoRepo(db)
	syncChangeRepo := sqlite.NewSyncChangeRepo(db)
	clientMutationRepo := sqlite.NewClientMutationRepo(db)
	sessionRepo := sqlite.NewSessionRepo(db)
	loginApprovalRepo := sqlite.NewLoginApprovalRepo(db)
	pushTokenRepo := sqlite.NewPushTokenRepo(db)

	accessService := service.NewAccessService(shareRepo, fileRepo, folderRepo)
	shareService := service.NewShareService(shareRepo, fileRepo, folderRepo, userRepo, accessService)
	passwordResetService := service.NewPasswordResetService(userRepo, passwordResetRepo)
	cryptoService := service.NewCryptoService(cryptoRepo, fileRepo, accessService)
	syncChangeService := service.NewSyncChangeService(syncChangeRepo, computerRepo)
	syncFeedService := service.NewSyncFeedService(syncChangeRepo, computerRepo, folderRepo, fileRepo)

	authService := service.NewAuthService(userRepo, email2faRepo, totpBackupRepo, sessionRepo, cfg.JWTSecret)
	expoPush := service.NewExpoPushService(pushTokenRepo)
	loginApprovalService := service.NewLoginApprovalService(loginApprovalRepo, pushTokenRepo, expoPush, authService, userRepo)
	fileService := service.NewFileService(fileRepo, userRepo, diskStorage, activityRepo, accessService, folderRepo, syncChangeService)
	computerService := service.NewComputerService(computerRepo, folderRepo)
	folderService := service.NewFolderService(folderRepo, fileRepo, userRepo, diskStorage, activityRepo, computerRepo, accessService, syncChangeService)

	// No admin account is created at install time. The first administrator is
	// configured in the browser at /setup after the server is running, which
	// avoids failing the boot on a mistyped install-time password.
	userCount, err := userRepo.Count(context.Background())
	if err != nil {
		log.Fatalf("Failed to count users: %v", err)
	}
	if userCount == 0 {
		log.Println("No admin account yet. Open /setup in a browser to create the administrator.")
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	fileService.StartTrashPurge(ctx)
	adminsettings.StartBackupScheduler(ctx)
	// Shared directories are plain host folders, so their contents are indexed
	// on a timer and refresh after writes through the mount API.
	publicshare.StartIndex(ctx)

	router := api.NewRouter(
		webFS,
		authService,
		fileService,
		folderService,
		computerService,
		syncFeedService,
		shareService,
		passwordResetService,
		accessService,
		cryptoService,
		fileRepo,
		userRepo,
		folderRepo,
		emailChangeRepo,
		commentRepo,
		activityRepo,
		searchRepo,
		approvalRepo,
		diskStorage,
		cfg.MaxUploadBytes,
		cfg.DataDir,
		clientMutationRepo,
		sqlite.NewUploadSessionRepo(db),
		loginApprovalService,
		groupRepo,
	)

	server := &http.Server{
		Addr:         fmt.Sprintf(":%d", cfg.Port),
		Handler:      router,
		ReadTimeout:  5 * time.Minute,
		WriteTimeout: 10 * time.Minute,
		IdleTimeout:  120 * time.Second,
	}

	listener, err := listenWithRetry(cfg.Port)
	if err != nil {
		log.Fatalf("Failed to listen on port %d: %v", cfg.Port, err)
	}

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	restartCh := make(chan struct{}, 1)
	appctl.SetRestart(func() {
		select {
		case restartCh <- struct{}{}:
		default:
		}
	})

	go func() {
		log.Printf("╔══════════════════════════════════════════╗")
		log.Printf("║           🚀 FreeDrive v1.0.0           ║")
		log.Printf("║   Your cloud. Your rules. Your server.  ║")
		log.Printf("╠══════════════════════════════════════════╣")
		log.Printf("║   Server: http://localhost:%d            ║", cfg.Port)
		log.Printf("║   Data:   %s                            ║", cfg.DataDir)
		log.Printf("╚══════════════════════════════════════════╝")
		log.Printf("Public shared directories: http://localhost:%d/public", cfg.Port)
		log.Printf("Runtime config file: %s", publicshare.ConfigPath())

		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server error: %v", err)
		}
	}()

	select {
	case <-quit:
		log.Println("Shutting down server...")
	case <-restartCh:
		log.Println("Restart requested: stopping the current process and starting a new one...")
		shutdownServer(server)
		if err := relaunch(); err != nil {
			log.Printf("Restart failed: %v", err)
			os.Exit(1)
		}
		return
	}

	shutdownServer(server)
	cancel()
	log.Println("Server stopped gracefully")
}

func shutdownServer(server *http.Server) {
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer shutdownCancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("Server forced shutdown: %v", err)
	}
}

// listenWithRetry waits for the port to be released, which happens when a
// restart hands over from the old process to the new one.
func listenWithRetry(port int) (net.Listener, error) {
	var lastErr error
	for attempt := 0; attempt < 25; attempt++ {
		ln, err := net.Listen("tcp", fmt.Sprintf(":%d", port))
		if err == nil {
			return ln, nil
		}
		lastErr = err
		time.Sleep(200 * time.Millisecond)
	}
	return nil, lastErr
}

// relaunch starts a fresh copy of this binary with the same arguments.
func relaunch() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, os.Args[1:]...)
	if wd, err := os.Getwd(); err == nil {
		cmd.Dir = wd
	}
	cmd.Env = os.Environ()
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	log.Printf("New process started (pid %d)", cmd.Process.Pid)
	return nil
}
