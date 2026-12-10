import { Router } from 'express'
import {
  getAllPersonnel,
  getPersonnel,
  postPersonnel,
  updatePersonnel,
  getPersonnelByAzureUid,
  addPersonnelToProgramTeam,
  removePersonnelFromProgramTeam,
  updatePersonnelById,
} from '../../models/personnel'
import { getPersonnelPrograms } from '../../models/program'
import { isAuthorized, requireLead } from '../../middleware/auth-middleware'

const personnelRouter = Router({ mergeParams: true })

export default (mainRouter: Router) => {
  mainRouter.use('/personnel', personnelRouter)

  // GET
  personnelRouter.get('/', async (req, res) => {
    try {
      const personnel = await getAllPersonnel()
      res.status(200).send(personnel)
    } catch (error) {
      console.error(error)
      res.status(400)
    }
  })

  // GET
  personnelRouter.get('/:id', async (req, res) => {
    try {
      const { id } = req.params
      const personnel = await getPersonnel(id)
      res.status(200).send(personnel)
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })

  // GET
  personnelRouter.get('/azure/:azureUid', isAuthorized(), async (req, res) => {
    try {
      const { azureUid } = req.params
      const personnel = await getPersonnelByAzureUid(azureUid)
      res.status(200).send(personnel)
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })

  // POST — leads-only (creates+attaches a new crew member to their team).
  personnelRouter.post('/', requireLead(), async (req, res) => {
    try {
      const personnelValues = req.body
      const createdPersonnel = await postPersonnel(personnelValues)
      res.status(200).send(createdPersonnel)
    } catch (error: any) {
      if (error.code === '23505') {
        return res.status(409).send({
          error: "This personnel is already on this program's team.",
        })
      }
      console.error(error)
      res.status(400).send(error)
    }
  })

  // POST — leads-only, and only for a program the caller is actually on
  // (isAuthorized() has no :programId path param to check here, so it just
  // populates res.locals.personnelProgramIds as a side effect; the actual
  // check is inline below against the body's programId).
  personnelRouter.post(
    '/team',
    isAuthorized(),
    requireLead(),
    async (req, res) => {
      try {
        const personnelValues = req.body
        if (
          !res.locals.personnelProgramIds?.includes(
            Number(personnelValues.programId),
          )
        ) {
          return res.status(403).send({
            message: 'Access to the requested resource is forbidden.',
          })
        }
        const createdPersonnel = await addPersonnelToProgramTeam({
          programId: personnelValues.programId,
          personnelId: personnelValues.personnelId,
        })
        res.status(200).send(createdPersonnel)
      } catch (error: any) {
        if (error.code === '23505') {
          return res.status(409).send({
            error: "This personnel is already on this program's team.",
          })
        }
        console.error(error)
        res.status(400).send(error)
      }
    },
  )

  // DELETE — same reasoning as POST /team above.
  personnelRouter.delete(
    '/team',
    isAuthorized(),
    requireLead(),
    async (req, res) => {
      try {
        const personnelValues = req.body
        if (
          !res.locals.personnelProgramIds?.includes(
            Number(personnelValues.programId),
          )
        ) {
          return res.status(403).send({
            message: 'Access to the requested resource is forbidden.',
          })
        }
        const deletedPersonnelCount = await removePersonnelFromProgramTeam({
          programId: personnelValues.programId,
          personnelId: personnelValues.personnelId,
        })

        if (deletedPersonnelCount > 0) {
          return res
            .status(200)
            .json({ success: true, deletedCount: deletedPersonnelCount })
        } else {
          return res
            .status(404)
            .json({ success: false, message: 'No record found' })
        }
      } catch (error) {
        console.error(error)
        res.status(400).send(error)
      }
    },
  )

  // Self-service only (the signed-in user editing their own profile) —
  // isAuthorized() 403s unless :azureUid is the caller's own.
  personnelRouter.put('/:azureUid', isAuthorized(), async (req, res) => {
    try {
      const { azureUid } = req.params
      const personnelValues = req.body
      const updatedPersonnel = await updatePersonnel({
        azureUid,
        personnelValues,
      })
      res.status(200).send(updatedPersonnel)
    } catch (error) {
      res.status(400).send(error)
    }
  })

  // Leads-only — this edits an arbitrary *teammate's* personnel record (crew
  // management in both the mobile app's CrewTabPanel and the dashboard's
  // Configuration Tables page), not a self-edit, so isAuthorized()'s
  // caller-must-match-:personnelId check would wrongly 403 the real caller
  // (hence the :targetPersonnelId param name, which isAuthorized() ignores).
  // Partial mitigation for "lead" being a global, not per-program, role:
  // require the target personnel to share at least one program with the
  // calling lead, so a lead can't edit someone in a program they have no
  // relationship to at all. Doesn't fully scope "lead of program A only" -
  // that needs a schema change (role lives on personnel, not per-program)
  // - but closes the totally-unrelated-program case.
  personnelRouter.put(
    '/id/:targetPersonnelId',
    isAuthorized(),
    requireLead(),
    async (req, res) => {
      try {
        const { targetPersonnelId: id } = req.params
        const personnelValues = req.body

        const targetPrograms = await getPersonnelPrograms(id)
        const targetProgramIds = targetPrograms.map((program) => program.id)
        const sharesProgram = targetProgramIds.some((programId) =>
          res.locals.personnelProgramIds?.includes(programId),
        )
        if (!sharesProgram) {
          return res.status(403).send({
            message: 'Access to the requested resource is forbidden.',
          })
        }

        const updatedPersonnel = await updatePersonnelById({
          id,
          personnelValues,
        })
        res.status(200).send(updatedPersonnel)
      } catch (error) {
        res.status(400).send(error)
      }
    },
  )
}
