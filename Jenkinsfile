pipeline {
    agent { label 'atlas-docker' }

    options {
        disableConcurrentBuilds()
        skipDefaultCheckout(true)
        timestamps()
        timeout(time: 35, unit: 'MINUTES')
    }

    // The Jenkins job reads this Jenkinsfile from the trusted dev branch.
    // Git SCM polling checks the same deployment branch.
    triggers {
        pollSCM('H/2 * * * *')
    }

    environment {
        VITAE_ENV_FILE = '/home/ninja/workspace/projects/vitae-forge/.env'
        TEXCOMPILER_ENV_FILE = '/home/ninja/.config/vitae-forge/texcompiler.env'
        TEXCOMPILER_DOCKER_NETWORK = 'texcompiler_default'
        STATE_DIR = '/var/lib/jenkins/atlas-deploy-state'
    }

    stages {
        stage('Checkout dev') {
            steps {
                checkout scm
                script {
                    env.DEPLOY_SHA = sh(
                        script: 'git rev-parse HEAD',
                        returnStdout: true
                    ).trim()

                    def previousSha = sh(
                        script: '''
                            mkdir -p "$STATE_DIR"
                            if [ -r "$STATE_DIR/vitae-forge-dev.sha" ]; then
                              cat "$STATE_DIR/vitae-forge-dev.sha"
                            fi
                        ''',
                        returnStdout: true
                    ).trim()

                    env.DEPLOY_REQUIRED = previousSha == env.DEPLOY_SHA ? 'false' : 'true'
                    currentBuild.description = "dev ${env.DEPLOY_SHA.take(7)}"
                    echo(env.DEPLOY_REQUIRED == 'true'
                        ? "New dev revision detected: ${env.DEPLOY_SHA}"
                        : "dev is unchanged; deployment skipped.")
                }
            }
        }

        stage('Preflight') {
            when {
                expression { env.DEPLOY_REQUIRED == 'true' }
            }
            steps {
                sh '''
                    set -euo pipefail

                    test -r "$VITAE_ENV_FILE" || {
                      echo "Vitae Forge .env is missing or unreadable by Jenkins."
                      exit 1
                    }
                    test -r "$TEXCOMPILER_ENV_FILE" || {
                      echo "The TexCompiler environment file is missing or unreadable by Jenkins."
                      exit 1
                    }
                    test -f "$WORKSPACE/docker-compose.yml"
                    test -f "$WORKSPACE/deploy/compose.atlas.yml"

                    # Compose expects .env beside the Compose project. Link the
                    # protected host file; never copy or print its contents.
                    if [ -e "$WORKSPACE/.env" ] && [ ! -L "$WORKSPACE/.env" ]; then
                      echo "Refusing to replace a non-symlink .env in the Jenkins workspace."
                      exit 1
                    fi
                    ln -sfn "$VITAE_ENV_FILE" "$WORKSPACE/.env"

                    docker network inspect "$TEXCOMPILER_DOCKER_NETWORK" >/dev/null

                    docker compose \
                      --project-name vitae-forge \
                      --project-directory "$WORKSPACE" \
                      --env-file "$VITAE_ENV_FILE" \
                      -f "$WORKSPACE/docker-compose.yml" \
                      -f "$WORKSPACE/deploy/compose.atlas.yml" \
                      config --quiet
                '''
            }
        }

        stage('Capture rollback image') {
            when {
                expression { env.DEPLOY_REQUIRED == 'true' }
            }
            steps {
                script {
                    env.OLD_IMAGE_ID = sh(
                        script: "docker inspect --format '{{.Image}}' vitae-forge-app-1 2>/dev/null || true",
                        returnStdout: true
                    ).trim()

                    if (env.OLD_IMAGE_ID) {
                        sh "docker image tag '${env.OLD_IMAGE_ID}' vitae-forge-app:atlas-rollback"
                        echo('Previous Vitae Forge image captured for rollback.')
                    } else {
                        echo('No existing Vitae Forge container; treating this as a first deployment.')
                    }
                }
            }
        }

        stage('Deploy and verify') {
            when {
                expression { env.DEPLOY_REQUIRED == 'true' }
            }
            steps {
                script {
                    try {
                        sh '''
                            set -euo pipefail

                            docker compose \
                              --project-name vitae-forge \
                              --project-directory "$WORKSPACE" \
                              --env-file "$VITAE_ENV_FILE" \
                              -f "$WORKSPACE/docker-compose.yml" \
                              -f "$WORKSPACE/deploy/compose.atlas.yml" \
                              up -d --build --wait

                            # Independent HTTP smoke test after Compose health.
                            healthy=0
                            for attempt in $(seq 1 30); do
                              if curl --fail --silent --show-error --max-time 5 \
                                  http://127.0.0.1:5050/login >/dev/null 2>&1; then
                                healthy=1
                                break
                              fi
                              sleep 3
                            done

                            if [ "$healthy" -ne 1 ]; then
                              echo "Vitae Forge /login health check failed."
                              exit 1
                            fi
                        '''
                    } catch (deploymentError) {
                        if (env.OLD_IMAGE_ID?.trim()) {
                            echo('Deployment failed; restoring the previous Vitae Forge image.')
                            try {
                                sh '''
                                    set -euo pipefail
                                    docker image tag "$OLD_IMAGE_ID" vitae-forge-app
                                    docker compose \
                                      --project-name vitae-forge \
                                      --project-directory "$WORKSPACE" \
                                      --env-file "$VITAE_ENV_FILE" \
                                      -f "$WORKSPACE/docker-compose.yml" \
                                      -f "$WORKSPACE/deploy/compose.atlas.yml" \
                                      up -d --no-build --force-recreate --wait
                                '''
                            } catch (rollbackError) {
                                echo("Vitae Forge rollback also failed: ${rollbackError}")
                            }
                        }
                        throw deploymentError
                    }
                }
            }
        }

        stage('Record deployed revision') {
            when {
                expression { env.DEPLOY_REQUIRED == 'true' }
            }
            steps {
                sh '''
                    set -euo pipefail
                    mkdir -p "$STATE_DIR"
                    printf '%s\\n' "$DEPLOY_SHA" > "$STATE_DIR/vitae-forge-dev.sha"
                '''
                echo("Vitae Forge deployed successfully at ${env.DEPLOY_SHA}.")
            }
        }
    }
}
