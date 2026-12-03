import jwt from 'jsonwebtoken';

// Exige un token válido y uno de los roles indicados
export const soloRoles = (...roles) => (req, res, next) => {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer '))
        return res.status(401).json({ error: 'No autorizado' });
    try {
        const payload = jwt.verify(auth.split(' ')[1], process.env.JWT_SECRET);
        if (!roles.includes(payload.rol))
            return res.status(403).json({ error: 'Sin permiso para esta función' });
        req.usuario = payload;
        next();
    } catch {
        return res.status(401).json({ error: 'Sesión inválida o vencida' });
    }
};
