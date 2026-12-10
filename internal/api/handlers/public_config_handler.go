package handlers

import (
	"net/http"

	"github.com/SunIBAS/file_driver_ai/internal/adminsettings"
	"github.com/SunIBAS/file_driver_ai/internal/publicshare"
)

// PublicConfig exposes only the default UI language; no private admin settings.
func PublicConfig(w http.ResponseWriter, r *http.Request) {
	language := adminsettings.ExplicitLanguage()
	if language == "" {
		language = publicshare.Get().Language
	}
	if language == "" {
		language = adminsettings.DefaultLanguage()
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]string{"language": language})
}
