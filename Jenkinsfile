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

        stage('Clone Repository') {
            steps {
                echo 'Cloning or updating Vitae Forge...'

                sh '''
                    set -e

                    mkdir -p "$(dirname "$APP_DIR")"

                    if [ -d "$APP_DIR/.git" ]; then
                        echo "Repository exists. Updating..."

                        git -c safe.directory="$APP_DIR" \
                            -C "$APP_DIR" fetch origin "$BRANCH"

                        git -c safe.directory="$APP_DIR" \
                            -C "$APP_DIR" reset --hard "origin/$BRANCH"
                    else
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

                            echo "Installing environment file..."
                            install -m 600 "$ENV_FILE" .env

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
                docker compose -p "$COMPOSE_PROJECT" ps -a || true
                docker compose -p "$COMPOSE_PROJECT" logs --tail=100 app || true
            '''
        }

        always {
            echo 'Pipeline execution finished.'
        }
    }
}
