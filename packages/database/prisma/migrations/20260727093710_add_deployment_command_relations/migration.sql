-- AddForeignKey
ALTER TABLE "deployment_commands" ADD CONSTRAINT "deployment_commands_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
