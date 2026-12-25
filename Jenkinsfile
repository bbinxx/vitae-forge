// Vitae Forge deployment pipeline.
//
// Configure the Jenkins job as "Pipeline script from SCM" with this file at the
// repository root. skipDefaultCheckout keeps this pipeline's own clone stage
// authoritative: it fetches into APP_DIR, where the Compose project lives.
//
// Runtime configuration comes from the "vitae" file credential (installed as
// .env, mode 600). TEXCOMPILER_URL and TEXCOMPILER_API_TOKEN belong in that
// file; a job-level environment variable overrides it when needed because the
// Compose files resolve those keys from the job environment first.
//
// Self-healing: the Bootstrap Agent stage installs whatever the agent is
// missing (git, Docker Engine, the docker compose plugin) using the detected
// package manager, starts the daemon, and degrades to a sudo wrapper when the
// agent user cannot reach Docker directly. The Deploy stage repairs a corrupt
// checkout, generates a stable JWT_SECRET when the credential does not carry
// one, and creates the external TexCompiler network when it is absent.
// Set SELF_HEAL=false in the job to turn repairs into hard failures instead.
pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        skipDefaultCheckout(true)
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        REPO_URL = 'https://github.com/bbinxx/vitae-forge.git'
        BRANCH = 'main'
        APP_DIR = '/home/ninja/workspace/applications/vitae-forge'
        COMPOSE_PROJECT = 'vitae-forge'
        // Optional end-to-end check: add RUN_TEX_VERIFY=true to the job's
        // environment to compile a synthetic document through TexCompiler
        // after the deploy. Leave it unset unless TEXCOMPILER_URL is
        // configured in .env.
    }

    stages {

        stage('Bootstrap Agent') {
            steps {
                echo 'Checking the agent has everything the deploy needs...'

                sh '''
                    set -e

                    SELF_HEAL="${SELF_HEAL:-true}"
                    STATE_DIR="$HOME/.vitae-forge"
                    HELPER="$STATE_DIR/docker-wrapper.sh"

                    echo "Agent bootstrap (SELF_HEAL=$SELF_HEAL)..."

                    fail() { echo "ERROR: $*" >&2; exit 1; }

                    # Run a command as root: directly when already root,
                    # through passwordless sudo otherwise.
                    run_root() {
                        if [ "$(id -u)" = "0" ]; then
                            "$@"
                        elif sudo -n true >/dev/null 2>&1; then
                            sudo -n "$@"
                        else
                            return 127
                        fi
                    }

                    PM=""
                    if command -v apt-get >/dev/null 2>&1; then PM=apt-get
                    elif command -v dnf >/dev/null 2>&1; then PM=dnf
                    elif command -v yum >/dev/null 2>&1; then PM=yum
                    elif command -v pacman >/dev/null 2>&1; then PM=pacman
                    elif command -v apk >/dev/null 2>&1; then PM=apk
                    fi

                    # install_pkgs returns non-zero instead of aborting so the
                    # caller can try a different installation route.
                    install_pkgs() {
                        [ "$SELF_HEAL" = "true" ] || return 1
                        [ -n "$PM" ] || return 1
                        run_root true >/dev/null 2>&1 || return 1
                        case "$PM" in
                            apt-get) run_root apt-get update -qq && run_root apt-get install -y "$@" ;;
                            dnf)     run_root dnf install -y "$@" ;;
                            yum)     run_root yum install -y "$@" ;;
                            pacman)  run_root pacman -Sy --noconfirm "$@" ;;
                            apk)     run_root apk add --no-cache "$@" ;;
                            *)       return 1 ;;
                        esac
                    }

                    require_cmd() {
                        cmd="$1"; shift
                        if command -v "$cmd" >/dev/null 2>&1; then
                            return 0
                        fi
                        echo "'$cmd' is missing; attempting auto-install ($*)..."
                        if install_pkgs "$@" && command -v "$cmd" >/dev/null 2>&1; then
                            echo "'$cmd' installed."
                            return 0
                        fi
                        return 1
                    }

                    # --- git -----------------------------------------------------
                    require_cmd git git || fail "git is not installed and could not be auto-installed on this agent."

                    # --- Docker Engine -------------------------------------------
                    if ! command -v docker >/dev/null 2>&1; then
                        echo "Docker Engine is missing; attempting auto-install..."
                        case "$PM" in
                            apt-get) install_pkgs docker.io || true ;;
                            dnf|yum) install_pkgs moby-engine || install_pkgs docker || true ;;
                            pacman)  install_pkgs docker || true ;;
                            apk)     install_pkgs docker || true ;;
                        esac
                    fi

                    if ! command -v docker >/dev/null 2>&1; then
                        echo "Falling back to the official get.docker.com installer..."
                        if require_cmd curl curl; then
                            run_root sh -c 'curl -fsSL https://get.docker.com | sh' \
                                || fail "Docker Engine auto-install failed; install it manually on this agent."
                        else
                            fail "Docker Engine is missing and neither a package manager nor curl is available to install it."
                        fi
                    fi
                    command -v docker >/dev/null 2>&1 || fail "docker is still unavailable after auto-install."

                    # --- docker compose plugin -----------------------------------
                    if ! docker compose version >/dev/null 2>&1; then
                        echo "'docker compose' plugin is missing; attempting auto-install..."
                        case "$PM" in
                            apt-get) install_pkgs docker-compose-plugin || true ;;
                            dnf|yum) install_pkgs docker-compose-plugin || true ;;
                            pacman)  install_pkgs docker-compose || true ;;
                            apk)     install_pkgs docker-cli-compose || true ;;
                        esac
                    fi

                    if ! docker compose version >/dev/null 2>&1; then
                        echo "Installing the standalone compose binary into ~/.docker/cli-plugins..."
                        case "$(uname -m)" in
                            x86_64|amd64) COMPOSE_ARCH=x86_64 ;;
                            aarch64|arm64) COMPOSE_ARCH=aarch64 ;;
                            armv7l|armv6l) COMPOSE_ARCH=armv7 ;;
                            *) COMPOSE_ARCH="" ;;
                        esac
                        if [ -z "$COMPOSE_ARCH" ]; then
                            fail "unsupported architecture $(uname -m); install docker compose manually."
                        fi
                        require_cmd curl curl || fail "curl is unavailable; cannot download the docker compose plugin."
                        mkdir -p "$HOME/.docker/cli-plugins"
                        curl -fsSL \
                            "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-$COMPOSE_ARCH" \
                            -o "$HOME/.docker/cli-plugins/docker-compose" \
                            || fail "downloading docker compose failed."
                        chmod +x "$HOME/.docker/cli-plugins/docker-compose"
                    fi
                    docker compose version >/dev/null 2>&1 || fail "docker compose is still unavailable after auto-install."

                    # --- daemon ---------------------------------------------------
                    if ! docker info >/dev/null 2>&1; then
                        echo "Docker daemon is not reachable; trying to start it..."
                        run_root systemctl start docker >/dev/null 2>&1 \
                            || run_root service docker start >/dev/null 2>&1 \
                            || true
                    fi

                    DOCKER_SUDO=""
                    if ! docker info >/dev/null 2>&1; then
                        if sudo -n docker info >/dev/null 2>&1; then
                            DOCKER_SUDO="1"
                            echo "This agent user cannot reach Docker directly; later stages will use a sudo wrapper."
                        else
                            fail "Docker daemon is unreachable and could not be started. Check 'systemctl status docker' on this agent."
                        fi
                    fi

                    # --- persist the wrapper for later stages ---------------------
                    mkdir -p "$STATE_DIR"
                    echo "VITAE_DOCKER_SUDO=$DOCKER_SUDO" > "$HELPER"
                    echo 'docker() { if [ -n "${VITAE_DOCKER_SUDO:-}" ]; then sudo -n docker "$@"; else command docker "$@"; fi; }' >> "$HELPER"
                    chmod 700 "$STATE_DIR"
                    chmod 600 "$HELPER"

                    echo "Agent ready: $(git --version | head -n1), $(docker compose version | head -n1)"
                '''
            }
        }

        stage('Clone Repository') {
            steps {
                echo 'Cloning or updating Vitae Forge...'

                sh '''
                    set -e

                    if [ -f "$HOME/.vitae-forge/docker-wrapper.sh" ]; then
                        . "$HOME/.vitae-forge/docker-wrapper.sh"
                    fi
                    SELF_HEAL="${SELF_HEAL:-true}"

                    mkdir -p "$(dirname "$APP_DIR")"

                    # Self-heal: a checkout with broken git metadata would make
                    # every later step fail confusingly.
                    if [ -d "$APP_DIR/.git" ]; then
                        if ! git -c safe.directory="$APP_DIR" -C "$APP_DIR" rev-parse --git-dir >/dev/null 2>&1; then
                            if [ "$SELF_HEAL" = "true" ]; then
                                echo "Existing checkout is corrupt; removing it so it can be cloned again..."
                                rm -rf "$APP_DIR"
                            else
                                echo "ERROR: $APP_DIR exists but is not a valid git checkout (SELF_HEAL=false)."
                                exit 1
                            fi
                        fi
                    fi

                    if [ -d "$APP_DIR/.git" ]; then
                        echo "Repository exists. Updating..."

                        # Self-heal: repoint origin if it was changed.
                        current_url="$(git -c safe.directory="$APP_DIR" -C "$APP_DIR" remote get-url origin 2>/dev/null || true)"
                        if [ -n "$current_url" ] && [ "$current_url" != "$REPO_URL" ]; then
                            echo "origin points at '$current_url'; repointing it to $REPO_URL"
                            git -c safe.directory="$APP_DIR" -C "$APP_DIR" remote set-url origin "$REPO_URL"
                        fi

                        git -c safe.directory="$APP_DIR" \
                            -C "$APP_DIR" fetch origin "$BRANCH"

                        git -c safe.directory="$APP_DIR" \
                            -C "$APP_DIR" reset --hard "origin/$BRANCH"
                    else
                        # Self-heal: an untracked directory without git metadata
                        # would break 'git clone'; move it aside instead.
                        if [ -d "$APP_DIR" ] && [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]; then
                            if [ "$SELF_HEAL" = "true" ]; then
                                stale="$APP_DIR.stale-$(date +%Y%m%d%H%M%S)"
                                echo "$APP_DIR exists without git metadata; moving it aside to $stale"
                                mv "$APP_DIR" "$stale"
                            else
                                echo "ERROR: $APP_DIR exists without git metadata (SELF_HEAL=false)."
                                exit 1
                            fi
                        fi

                        echo "Cloning repository..."

                        git clone \
                            --branch "$BRANCH" \
                            "$REPO_URL" \
                            "$APP_DIR"
                    fi

                    echo "Current commit:"
                    git -C "$APP_DIR" log -1 --oneline
                '''
            }
        }

        stage('Deploy Application') {
            steps {
                dir("${APP_DIR}") {

                    withCredentials([
                        file(
                            credentialsId: 'vitae',
                            variable: 'ENV_FILE'
                        )
                    ]) {
                        echo 'Deploying Vitae Forge...'

                        sh '''
                            set -e

                            if [ -f "$HOME/.vitae-forge/docker-wrapper.sh" ]; then
                                . "$HOME/.vitae-forge/docker-wrapper.sh"
                            fi
                            SELF_HEAL="${SELF_HEAL:-true}"
                            STATE_DIR="$HOME/.vitae-forge"

                            echo "Installing environment file..."
                            install -m 600 "$ENV_FILE" .env
                            chmod 600 .env

                            # --- configuration self-heal --------------------------
                            if ! grep -q '^DATABASE_URL=..*' .env; then
                                echo "ERROR: DATABASE_URL is missing or empty in the 'vitae' credential (.env)."
                                echo "       Edit the credential under Jenkins > Manage Jenkins > Credentials and set DATABASE_URL."
                                exit 1
                            fi

                            if ! grep -q '^JWT_SECRET=..*' .env; then
                                # Generated once and kept outside the workspace so
                                # sessions survive re-clones and redeploys.
                                mkdir -p "$STATE_DIR"
                                chmod 700 "$STATE_DIR"
                                secret_file="$STATE_DIR/jwt-secret"
                                if [ -s "$secret_file" ]; then
                                    secret="$(tr -d '[:space:]' < "$secret_file")"
                                    echo "Credential has no JWT_SECRET; reusing the one generated previously."
                                else
                                    if command -v openssl >/dev/null 2>&1; then
                                        secret="$(openssl rand -hex 32)"
                                    else
                                        secret="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d '[:space:]')"
                                    fi
                                    (umask 077 && echo "$secret" > "$secret_file")
                                    echo "Credential has no JWT_SECRET; generated one and stored it in $secret_file."
                                fi
                                echo "" >> .env
                                echo "JWT_SECRET=$secret" >> .env
                            fi

                            if ! grep -q '^TEXCOMPILER_URL=..*' .env; then
                                echo "WARNING: TEXCOMPILER_URL is not set. The app will start, but PDF preview/export"
                                echo "         returns 503 until TEXCOMPILER_URL and TEXCOMPILER_API_TOKEN are added"
                                echo "         to the 'vitae' credential."
                            fi

                            # --- Docker network self-heal ------------------------
                            NET="${TEXCOMPILER_DOCKER_NETWORK:-texcompiler_default}"
                            if ! docker network inspect "$NET" >/dev/null 2>&1; then
                                if [ "$SELF_HEAL" = "true" ]; then
                                    echo "Docker network '$NET' does not exist; creating it so the stack can start."
                                    docker network create "$NET" >/dev/null || {
                                        echo "ERROR: could not create Docker network '$NET'."
                                        exit 1
                                    }
                                    echo "NOTE: PDF compilation will fail until the TexCompiler service is attached to '$NET'."
                                else
                                    echo "ERROR: Docker network '$NET' does not exist (SELF_HEAL=false)."
                                    exit 1
                                fi
                            fi

                            # Fail fast on a broken Compose configuration
                            # (missing env file, bad interpolation) before any
                            # container is touched.
                            echo "Validating Compose configuration..."
                            docker compose \
                                -p "$COMPOSE_PROJECT" \
                                -f docker-compose.yml \
                                -f deploy/compose.atlas.yml \
                                config --quiet

                            echo "Building and starting containers..."
                            docker compose \
                                -p "$COMPOSE_PROJECT" \
                                -f docker-compose.yml \
                                -f deploy/compose.atlas.yml \
                                up -d --build

                            echo "Waiting for the app container to become healthy..."
                            status="unknown"
                            i=0
                            while [ "$i" -lt 60 ]; do
                                cid="$(docker compose \
                                    -p "$COMPOSE_PROJECT" \
                                    -f docker-compose.yml \
                                    -f deploy/compose.atlas.yml \
                                    ps -q app || true)"
                                if [ -n "$cid" ]; then
                                    status="$(docker inspect \
                                        -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' \
                                        "$cid" 2>/dev/null || echo unknown)"
                                else
                                    status="missing"
                                fi

                                case "$status" in
                                    healthy)
                                        echo "App is healthy."
                                        break
                                        ;;
                                    exited|dead|missing)
                                        echo "App container is not viable (status: $status)."
                                        docker compose \
                                            -p "$COMPOSE_PROJECT" \
                                            -f docker-compose.yml \
                                            -f deploy/compose.atlas.yml \
                                            ps -a || true
                                        docker compose \
                                            -p "$COMPOSE_PROJECT" \
                                            -f docker-compose.yml \
                                            -f deploy/compose.atlas.yml \
                                            logs --tail=100 app || true
                                        exit 1
                                        ;;
                                esac

                                i=$((i + 1))
                                sleep 5
                            done

                            if [ "$status" != "healthy" ]; then
                                echo "Timed out waiting for app health (last status: $status)."
                                docker compose \
                                    -p "$COMPOSE_PROJECT" \
                                    -f docker-compose.yml \
                                    -f deploy/compose.atlas.yml \
                                    ps -a || true
                                docker compose \
                                    -p "$COMPOSE_PROJECT" \
                                    -f docker-compose.yml \
                                    -f deploy/compose.atlas.yml \
                                    logs --tail=100 app || true
                                exit 1
                            fi

                            echo "Deployment command completed."
                        '''
                    }
                }
            }
        }

        stage('Deployment Status') {
            steps {
                dir("${APP_DIR}") {
                    echo 'Checking container status...'

                    sh '''
                        set -e

                        if [ -f "$HOME/.vitae-forge/docker-wrapper.sh" ]; then
                            . "$HOME/.vitae-forge/docker-wrapper.sh"
                        fi

                        docker compose \
                            -p "$COMPOSE_PROJECT" \
                            -f docker-compose.yml \
                            -f deploy/compose.atlas.yml \
                            ps

                        cid="$(docker compose \
                            -p "$COMPOSE_PROJECT" \
                            -f docker-compose.yml \
                            -f deploy/compose.atlas.yml \
                            ps -q app)"

                        state="$(docker inspect -f '{{.State.Status}}' "$cid")"
                        if [ "$state" != "running" ]; then
                            echo "app container state is '$state', expected 'running'."
                            exit 1
                        fi

                        echo "app container is running."
                    '''
                }
            }
        }

        stage('Verify TexCompiler') {
            when {
                expression { env.RUN_TEX_VERIFY == 'true' }
            }
            steps {
                dir("${APP_DIR}") {
                    echo 'Running TexCompiler integration verification...'

                    sh '''
                        set -e

                        if [ -f "$HOME/.vitae-forge/docker-wrapper.sh" ]; then
                            . "$HOME/.vitae-forge/docker-wrapper.sh"
                        fi

                        docker compose \
                            -p "$COMPOSE_PROJECT" \
                            -f docker-compose.yml \
                            -f deploy/compose.atlas.yml \
                            exec -T -e EXPECT_NO_TEX=1 app python - \
                            < scripts/verify-texcompiler.py
                    '''
                }
            }
        }
    }

    post {
        success {
            echo 'Vitae Forge deployment completed successfully!'
        }

        failure {
            echo 'Deployment failed. Check the Jenkins Console Output.'

            // Best-effort diagnostics; never mask the original failure.
            sh '''
                cd "$APP_DIR" 2>/dev/null || exit 0
                if [ -f "$HOME/.vitae-forge/docker-wrapper.sh" ]; then
                    . "$HOME/.vitae-forge/docker-wrapper.sh"
                fi
                docker compose -p "$COMPOSE_PROJECT" ps -a || true
                docker compose -p "$COMPOSE_PROJECT" logs --tail=100 app || true
            '''
        }

        always {
            echo 'Pipeline execution finished.'
        }
    }
}
