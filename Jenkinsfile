pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '15'))
    }

    parameters {
        string(
            name: 'ENV_FILE',
            defaultValue: '.env',
            description: 'Path to the .env file on the Jenkins agent (keep it outside the workspace so cleanups do not wipe it).'
        )
        booleanParam(
            name: 'RUN_TEX_VERIFY',
            defaultValue: false,
            description: 'Compile a test document through TexCompiler after deploy.'
        )
    }

    environment {
        COMPOSE_PROJECT_NAME = 'vitae-forge'
        VITAE_ENV_FILE       = "${params.ENV_FILE}"
    }

    stages {
        stage('Preflight') {
            steps {
                sh '''
                    set -eu
                    if [ ! -f "$VITAE_ENV_FILE" ]; then
                      echo "Missing env file: $VITAE_ENV_FILE"
                      exit 1
                    fi
                    if [ ! -r "$VITAE_ENV_FILE" ]; then
                      echo "Permission denied reading env file: $VITAE_ENV_FILE"
                      echo "Host fix: sudo chown ninja:jenkins '$VITAE_ENV_FILE' && sudo chmod 640 '$VITAE_ENV_FILE'"
                      exit 1
                    fi
                    docker compose --env-file "$VITAE_ENV_FILE" config --quiet
                '''
            }
        }

        stage('Build & Deploy') {
            steps {
                sh 'docker compose --env-file "$VITAE_ENV_FILE" up -d --build --force-recreate'
            }
        }

        stage('Verify') {
            steps {
                sh '''
                    set -eu
                    cid="$(docker compose --env-file "$VITAE_ENV_FILE" ps -q app)"
                    test -n "$cid" || { echo "app container not found"; exit 1; }

                    for attempt in $(seq 1 60); do
                      status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo unknown)"
                      case "$status" in
                        healthy)
                          echo "App is healthy."
                          docker compose --env-file "$VITAE_ENV_FILE" ps
                          exit 0
                          ;;
                        exited|dead)
                          echo "App container failed (status: $status)."
                          exit 1
                          ;;
                      esac
                      sleep 3
                    done
                    echo "Timed out waiting for app health (last status: $status)."
                    exit 1
                '''
            }
        }

        stage('Verify TexCompiler') {
            when {
                expression { params.RUN_TEX_VERIFY }
            }
            steps {
                sh '''
                    set -eu
                    docker compose --env-file "$VITAE_ENV_FILE" exec -T -e EXPECT_NO_TEX=1 app python - \
                      < scripts/verify-texcompiler.py
                '''
            }
        }
    }

    post {
        failure {
            script {
                try {
                    sh 'docker compose --env-file "$VITAE_ENV_FILE" ps -a; docker compose --env-file "$VITAE_ENV_FILE" logs --tail 100 app'
                } catch (err) {
                    echo "Diagnostics skipped: ${err.message}"
                }
            }
        }
    }
}